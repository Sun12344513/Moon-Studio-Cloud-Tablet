import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { inspectFileSignature, MAX_UPLOAD_SIZE_BYTES } from '../src/lib/guestPolicy.ts';
import type { UploadedFileRecord } from '../src/lib/types.ts';
import { requireGuestAuth, type AuthenticatedRequest } from './auth.ts';
import { androidRuntime } from './androidRuntime.ts';
import { store, UPLOADS_DIR } from './store.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_SIZE_BYTES,
    files: 10,
  },
});

function getGuestUploadDir(guestId: string): string {
  const safeGuestId = path.basename(guestId);
  const dir = path.resolve(UPLOADS_DIR, safeGuestId);
  if (!dir.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid guest storage boundary');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveConfinedFilePath(guestId: string, fileId: string): string {
  const guestDir = getGuestUploadDir(guestId);
  const safeFileId = path.basename(fileId);
  const resolved = path.resolve(guestDir, safeFileId);
  if (!resolved.startsWith(guestDir + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return resolved;
}

export function createFileRouter(): express.Router {
  const router = express.Router();
  router.use(requireGuestAuth);

  router.get('/', (req: AuthenticatedRequest, res) => {
    const files = store.listFiles(req.guest!.guestId);
    res.json({ files });
  });

  router.post('/upload', upload.single('file'), (req: AuthenticatedRequest, res) => {
    const guest = req.guest!;
    if (!req.file) {
      res.status(400).json({
        errorCode: 'FILE_UPLOAD_FAILURE',
        message: 'No file payload was received.',
      });
      return;
    }

    const originalName = path.basename(req.file.originalname || 'upload.bin').slice(0, 160);
    const header = new Uint8Array(req.file.buffer.subarray(0, 32));
    const validation = inspectFileSignature(originalName, req.file.size, header);

    if (!validation.valid) {
      store.addLog(guest.guestId, {
        level: 'WARN',
        source: 'storage',
        message: `Rejected file upload "${originalName}": ${validation.reason}`,
      });
      res.status(400).json({
        errorCode: 'FILE_UPLOAD_FAILURE',
        message: validation.reason ?? 'File validation failed.',
      });
      return;
    }

    const fileId = `fil_${crypto.randomBytes(8).toString('hex')}`;
    const targetPath = resolveConfinedFilePath(guest.guestId, `${fileId}.${validation.extension}`);
    fs.writeFileSync(targetPath, req.file.buffer);

    let apkVerified: boolean | undefined;
    if (validation.isApk) {
      // Inspect ZIP central directory / entries for AndroidManifest.xml
      apkVerified = req.file.buffer.includes(Buffer.from('AndroidManifest.xml'));
    }

    const record: UploadedFileRecord = {
      fileId,
      guestId: guest.guestId,
      originalName,
      mimeType: req.file.mimetype || validation.detectedType,
      detectedType: validation.detectedType,
      sizeBytes: req.file.size,
      uploadedAt: Date.now(),
      apkVerified,
      lastInstallStatus: validation.isApk ? 'not_installed' : undefined,
    };

    store.addFile(guest.guestId, record);
    store.addActivity(guest.guestId, {
      category: 'file',
      action: 'Uploaded file',
      detail: `${originalName} (${validation.detectedType})`,
      status: 'ok',
    });
    store.addLog(guest.guestId, {
      level: 'INFO',
      source: 'storage',
      message: `Stored ${originalName} (${req.file.size} bytes, verified ${validation.detectedType}).`,
    });

    res.status(201).json({ file: record });
  });

  router.get('/:fileId/download', (req: AuthenticatedRequest, res) => {
    const guest = req.guest!;
    const fileId = String(req.params.fileId);
    const record = store.getFile(guest.guestId, fileId);
    if (!record) {
      res.status(404).json({ message: 'File not found in your isolated workspace.' });
      return;
    }

    const ext = record.originalName.includes('.') ? record.originalName.split('.').pop()!.toLowerCase() : 'bin';
    const filePath = resolveConfinedFilePath(guest.guestId, `${fileId}.${ext}`);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ message: 'File binary missing from storage.' });
      return;
    }

    res.download(filePath, record.originalName);
  });

  router.post('/:fileId/install-apk', async (req: AuthenticatedRequest, res) => {
    const guest = req.guest!;
    const fileId = String(req.params.fileId);
    const record = store.getFile(guest.guestId, fileId);
    if (!record) {
      res.status(404).json({ message: 'APK record not found in your workspace.' });
      return;
    }

    if (!record.originalName.toLowerCase().endsWith('.apk')) {
      res.status(400).json({ message: 'Only verified .apk packages can be installed.' });
      return;
    }

    if (record.apkVerified === false) {
      const msg = 'Package failed AndroidManifest.xml integrity verification and was blocked before installation.';
      store.updateFile(guest.guestId, fileId, {
        lastInstallStatus: 'failed',
        lastInstallMessage: msg,
      });
      res.status(400).json({ errorCode: 'FILE_UPLOAD_FAILURE', message: msg });
      return;
    }

    const apkPath = resolveConfinedFilePath(guest.guestId, `${fileId}.apk`);
    const result = await androidRuntime.installApk(guest.guestId, apkPath, record.originalName);

    const updated = store.updateFile(guest.guestId, fileId, {
      lastInstallStatus: result.ok ? 'installed' : 'failed',
      lastInstallMessage: result.message,
    });

    if (!result.ok) {
      res.status(503).json({
        errorCode: result.errorCode ?? 'ANDROID_RUNTIME_UNAVAILABLE',
        message: result.message,
        file: updated,
      });
      return;
    }

    res.json({ message: result.message, file: updated });
  });

  router.delete('/:fileId', (req: AuthenticatedRequest, res) => {
    const guest = req.guest!;
    const fileId = String(req.params.fileId);
    const record = store.getFile(guest.guestId, fileId);
    if (!record) {
      res.status(404).json({ message: 'File not found.' });
      return;
    }

    const ext = record.originalName.includes('.') ? record.originalName.split('.').pop()!.toLowerCase() : 'bin';
    const filePath = resolveConfinedFilePath(guest.guestId, `${fileId}.${ext}`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    store.deleteFile(guest.guestId, fileId);
    store.addActivity(guest.guestId, {
      category: 'file',
      action: 'Deleted file',
      detail: record.originalName,
      status: 'ok',
    });

    res.json({ deleted: true });
  });

  return router;
}
