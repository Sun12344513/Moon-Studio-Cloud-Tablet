import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProvisioningProgress, ProvisioningState } from '../src/lib/types.ts';
import { appConfig } from './config.ts';

const execFileAsync = promisify(execFile);

export const GOOGLE_REPO_BASE_URL = 'https://dl.google.com/android/repository/';
export const GOOGLE_SYS_IMG_XML_URL =
  'https://dl.google.com/android/repository/sys-img/android/sys-img2-3.xml';
export const GOOGLE_TOOLS_XML_URL = 'https://dl.google.com/android/repository/repository2-3.xml';

export const TARGET_SYSTEM_IMAGE_PKG = 'system-images;android-33;default;x86_64';
export const TARGET_EMULATOR_PKG = 'emulator';
export const TARGET_PLATFORM_TOOLS_PKG = 'platform-tools';

const ALLOWED_DOWNLOAD_HOSTS = new Set(['dl.google.com']);
const MIN_SYSTEM_IMG_BYTES = 64 * 1024 * 1024;
const MIN_FREE_DISK_FOR_DOWNLOAD_BYTES = 4 * 1024 * 1024 * 1024;
const MIN_FREE_DISK_CACHED_BYTES = 512 * 1024 * 1024;
const MIN_RAM_BYTES = 2 * 1024 * 1024 * 1024;

export interface ParsedRepoArchive {
  packagePath: string;
  url: string;
  sizeBytes: number;
  sha1: string;
  revision: string;
  licenseId: string;
}

export interface SystemRequirementResult {
  ok: boolean;
  reasons: string[];
}

export function validateAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveConfinedRuntimePath(baseDir: string, ...parts: string[]): string {
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, ...parts);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Path confinement violation: ${resolved} escapes ${root}`);
  }
  return resolved;
}

/**
 * Parses Google's official Android SDK repository XML (sys-img2-3.xml / repository2-3.xml)
 * for a specific remotePackage path and extracts its Linux x64 archive URL, size, and SHA-1.
 */
export function parseAndroidRepositoryXml(
  xml: string,
  targetPackagePath: string,
  baseUrl: string = GOOGLE_REPO_BASE_URL
): ParsedRepoArchive | null {
  const pkgRegex = /<remotePackage\s+path="([^"]+)"[^>]*>([\s\S]*?)<\/remotePackage>/g;
  let match: RegExpExecArray | null;
  let fallback: ParsedRepoArchive | null = null;
  let stableBest: ParsedRepoArchive | null = null;

  while ((match = pkgRegex.exec(xml)) !== null) {
    const pkgPath = match[1];
    if (pkgPath !== targetPackagePath) continue;

    const body = match[2];
    const revisionBlock = body.match(/<revision>([\s\S]*?)<\/revision>/)?.[1] ?? '';
    const major = revisionBlock.match(/<major>(\d+)<\/major>/)?.[1] ?? '0';
    const minor = revisionBlock.match(/<minor>(\d+)<\/minor>/)?.[1] ?? '0';
    const micro = revisionBlock.match(/<micro>(\d+)<\/micro>/)?.[1] ?? '0';
    const revision = `${major}.${minor}.${micro}`;
    const licenseId = body.match(/<uses-license\s+ref="([^"]+)"/)?.[1] ?? 'android-sdk-license';
    const channelRef = body.match(/<channelRef\s+ref="([^"]+)"/)?.[1] ?? 'channel-0';

    const archiveRegex = /<archive>([\s\S]*?)<\/archive>/g;
    let archMatch: RegExpExecArray | null;
    while ((archMatch = archiveRegex.exec(body)) !== null) {
      const archiveBody = archMatch[1];
      const hostOs = archiveBody.match(/<host-os>([^<]+)<\/host-os>/)?.[1];
      const hostArch = archiveBody.match(/<host-arch>([^<]+)<\/host-arch>/)?.[1];

      // System images omit host-os/host-arch; tools archives specify linux + x64
      if (hostOs && hostOs !== 'linux') continue;
      if (hostArch && hostArch !== 'x64') continue;

      const sizeRaw = archiveBody.match(/<complete>[\s\S]*?<size>(\d+)<\/size>/)?.[1];
      const sha1 = archiveBody.match(/<complete>[\s\S]*?<checksum[^>]*>([a-fA-F0-9]{40})<\/checksum>/)?.[1];
      const urlRel = archiveBody.match(/<complete>[\s\S]*?<url>([^<]+)<\/url>/)?.[1];

      if (!sizeRaw || !sha1 || !urlRel) continue;
      const resolvedUrl = /^https?:\/\//i.test(urlRel)
        ? urlRel
        : new URL(urlRel.replace(/^\/+/, ''), baseUrl).toString();
      if (!validateAllowedDownloadUrl(resolvedUrl)) continue;

      const candidate: ParsedRepoArchive = {
        packagePath: pkgPath,
        url: resolvedUrl,
        sizeBytes: Number.parseInt(sizeRaw, 10),
        sha1: sha1.toLowerCase(),
        revision,
        licenseId,
      };
      fallback = candidate;
      if (channelRef === 'channel-0' || licenseId === 'android-sdk-license') {
        stableBest = candidate;
      }
      break;
    }
  }

  return stableBest ?? fallback;
}

export function evaluateSystemRequirements(input: {
  freeDiskBytes: number;
  ramTotalBytes: number;
  cpuCores: number;
  arch: string;
  platform: string;
  imageAlreadyExtracted: boolean;
}): SystemRequirementResult {
  const reasons: string[] = [];

  if (input.platform !== 'linux') {
    reasons.push(`Unsupported host platform "${input.platform}" (Linux required for Android runtime).`);
  }
  if (input.arch !== 'x64') {
    reasons.push(`Unsupported CPU architecture "${input.arch}" (x64 required for x86_64 image).`);
  }
  if (input.cpuCores < 1) {
    reasons.push('At least 1 CPU core is required.');
  }
  if (input.ramTotalBytes > 0 && input.ramTotalBytes < MIN_RAM_BYTES) {
    reasons.push(
      `Insufficient host memory (${Math.round(input.ramTotalBytes / 1024 ** 2)} MB; minimum 2048 MB required).`
    );
  }

  const requiredDisk = input.imageAlreadyExtracted
    ? MIN_FREE_DISK_CACHED_BYTES
    : MIN_FREE_DISK_FOR_DOWNLOAD_BYTES;
  if (input.freeDiskBytes > 0 && input.freeDiskBytes < requiredDisk) {
    reasons.push(
      `Insufficient free disk space (${(input.freeDiskBytes / 1024 ** 3).toFixed(2)} GB available; ${(requiredDisk / 1024 ** 3).toFixed(2)} GB required).`
    );
  }

  return { ok: reasons.length === 0, reasons };
}

export function hasExtractedSystemImage(imageBaseDir: string): { valid: boolean; sysImgDir: string | null } {
  const candidates = [
    path.join(imageBaseDir, 'android-33', 'x86_64'),
    path.join(imageBaseDir, 'x86_64'),
    imageBaseDir,
  ];
  for (const dir of candidates) {
    try {
      const kernel = path.join(dir, 'kernel-ranchu');
      const ramdisk = path.join(dir, 'ramdisk.img');
      const system = path.join(dir, 'system.img');
      const vendor = path.join(dir, 'vendor.img');
      const userdata = path.join(dir, 'userdata.img');
      if (
        fs.existsSync(kernel) &&
        fs.existsSync(ramdisk) &&
        fs.existsSync(system) &&
        fs.existsSync(vendor) &&
        fs.existsSync(userdata) &&
        fs.statSync(system).size >= MIN_SYSTEM_IMG_BYTES
      ) {
        return { valid: true, sysImgDir: dir };
      }
    } catch {
      // Keep checking candidate paths
    }
  }
  return { valid: false, sysImgDir: null };
}

function ensureExecutable(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      const mode = fs.statSync(filePath).mode & 0o777;
      if ((mode & 0o111) !== 0o111) {
        fs.chmodSync(filePath, 0o755);
      }
    }
  } catch {
    // Ignore permission errors on read-only paths
  }
}

export function ensureEmulatorPermissions(emulatorDir: string): void {
  const candidates = [
    path.join(emulatorDir, 'emulator'),
    path.join(emulatorDir, 'crashpad_handler'),
    path.join(emulatorDir, 'netsimd'),
    path.join(emulatorDir, 'mksdcard'),
    path.join(emulatorDir, 'qemu', 'linux-x86_64', 'qemu-system-x86_64-headless'),
    path.join(emulatorDir, 'qemu', 'linux-x86_64', 'qemu-system-x86_64'),
  ];
  for (const bin of candidates) {
    ensureExecutable(bin);
  }
}

export function hasInstalledEmulator(emulatorDir: string): { valid: boolean; emulatorBin: string | null } {
  try {
    const emulatorBin = path.join(emulatorDir, 'emulator');
    const qemuHeadless = path.join(emulatorDir, 'qemu', 'linux-x86_64', 'qemu-system-x86_64-headless');
    const netsimd = path.join(emulatorDir, 'netsimd');
    const libWebRtc = path.join(emulatorDir, 'lib64', 'libandroid-webrtc.so');
    const libEmuShared = path.join(emulatorDir, 'lib64', 'libandroid-emu-shared.so');
    const libGfx = path.join(emulatorDir, 'lib64', 'libgfxstream_backend.so');
    const verifiedMarker = path.join(emulatorDir, '.verified.json');
    if (
      fs.existsSync(emulatorBin) &&
      fs.existsSync(qemuHeadless) &&
      fs.existsSync(netsimd) &&
      fs.existsSync(libWebRtc) &&
      fs.existsSync(libEmuShared) &&
      fs.existsSync(libGfx) &&
      fs.existsSync(verifiedMarker)
    ) {
      ensureEmulatorPermissions(emulatorDir);
      return { valid: true, emulatorBin };
    }
  } catch {
    // Not installed
  }
  return { valid: false, emulatorBin: null };
}

export function resolveAdbBinaryPath(): string | null {
  const sdkAdb = path.join(appConfig.runtimeDir, 'sdk', 'platform-tools', 'adb');
  if (fs.existsSync(sdkAdb)) {
    ensureExecutable(sdkAdb);
    return sdkAdb;
  }
  for (const sysPath of ['/usr/bin/adb', '/usr/local/bin/adb']) {
    if (fs.existsSync(sysPath)) return sysPath;
  }
  return null;
}

async function computeFileSha1(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

async function fetchTextWithTimeout(url: string, timeoutMs = 15_000): Promise<string> {
  if (!validateAllowedDownloadUrl(url)) {
    throw new Error(`Blocked disallowed repository URL: ${url}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export type ProvisioningListener = (progress: ProvisioningProgress) => void;

export class ProvisioningService {
  private progress: ProvisioningProgress;
  private listeners = new Set<ProvisioningListener>();
  private inFlight: Promise<ProvisioningProgress> | null = null;
  private cachedSysImgDir: string | null = null;
  private cachedEmulatorBin: string | null = null;

  constructor() {
    const imgCheck = hasExtractedSystemImage(appConfig.runtimeImagesDir);
    const emuDir = path.join(appConfig.runtimeDir, 'emulator');
    const emuCheck = hasInstalledEmulator(emuDir);
    this.cachedSysImgDir = imgCheck.sysImgDir;
    this.cachedEmulatorBin = emuCheck.emulatorBin;

    this.progress = {
      state: 'Checking Environment',
      detail: 'Initializing zero-config non-KVM Android 13 provisioner.',
      bytesDownloaded: 0,
      totalBytes: 0,
      percent: null,
      imageSourceUrl: null,
      expectedSha1: null,
      verifiedSha1: null,
      imageCachedOnDisk: imgCheck.valid,
      runtimeInstalledOnDisk: emuCheck.valid,
      error: null,
      updatedAt: Date.now(),
      attempt: 0,
    };
  }

  getProgress(): ProvisioningProgress {
    const imgCheck = hasExtractedSystemImage(appConfig.runtimeImagesDir);
    const emuCheck = hasInstalledEmulator(path.join(appConfig.runtimeDir, 'emulator'));
    this.cachedSysImgDir = imgCheck.sysImgDir;
    this.cachedEmulatorBin = emuCheck.emulatorBin;
    return {
      ...this.progress,
      imageCachedOnDisk: imgCheck.valid,
      runtimeInstalledOnDisk: emuCheck.valid,
    };
  }

  getResolvedPaths(): { sysImgDir: string | null; emulatorBin: string | null; adbBin: string | null } {
    const imgCheck = hasExtractedSystemImage(appConfig.runtimeImagesDir);
    const emuCheck = hasInstalledEmulator(path.join(appConfig.runtimeDir, 'emulator'));
    this.cachedSysImgDir = imgCheck.sysImgDir;
    this.cachedEmulatorBin = emuCheck.emulatorBin;
    return {
      sysImgDir: this.cachedSysImgDir,
      emulatorBin: this.cachedEmulatorBin,
      adbBin: resolveAdbBinaryPath(),
    };
  }

  onProgress(listener: ProvisioningListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private update(patch: Partial<ProvisioningProgress>): ProvisioningProgress {
    this.progress = {
      ...this.progress,
      ...patch,
      updatedAt: Date.now(),
    };
    const snapshot = this.getProgress();
    for (const cb of this.listeners) {
      try {
        cb(snapshot);
      } catch {
        // Ignore listener errors
      }
    }
    return snapshot;
  }

  setStage(state: ProvisioningState, detail: string, extra?: Partial<ProvisioningProgress>): ProvisioningProgress {
    return this.update({
      state,
      detail,
      error: state === 'Failed' ? detail : null,
      ...(extra ?? {}),
    });
  }

  private async downloadArchiveWithResume(
    archive: ParsedRepoArchive,
    destZipPath: string,
    label: string
  ): Promise<string> {
    if (!validateAllowedDownloadUrl(archive.url)) {
      throw new Error(`Disallowed archive download URL: ${archive.url}`);
    }
    fs.mkdirSync(path.dirname(destZipPath), { recursive: true });

    let existingSize = 0;
    if (fs.existsSync(destZipPath)) {
      existingSize = fs.statSync(destZipPath).size;
      if (existingSize > archive.sizeBytes) {
        fs.unlinkSync(destZipPath);
        existingSize = 0;
      }
    }

    if (existingSize < archive.sizeBytes) {
      const headers: Record<string, string> = {};
      if (existingSize > 0) {
        headers.Range = `bytes=${existingSize}-`;
      }

      const res = await fetch(archive.url, { headers });
      if (!res.ok && res.status !== 206) {
        throw new Error(`Download failed for ${label}: HTTP ${res.status}`);
      }

      const append = res.status === 206 && existingSize > 0;
      let received = append ? existingSize : 0;
      const total = archive.sizeBytes || Number.parseInt(res.headers.get('content-length') || '0', 10);

      const writeStream = fs.createWriteStream(destZipPath, { flags: append ? 'a' : 'w' });
      const reader = res.body?.getReader();
      if (!reader) {
        writeStream.close();
        throw new Error(`Empty response stream while downloading ${label}`);
      }

      let lastEmit = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;

          if (!writeStream.write(value)) {
            await new Promise<void>((resolve) => writeStream.once('drain', resolve));
          }
          received += value.byteLength;
          const now = Date.now();
          if (now - lastEmit >= 350 || received >= total) {
            lastEmit = now;
            const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
            this.update({
              state: 'Downloading Android Image',
              detail: `Downloading ${label}: ${(received / 1024 ** 2).toFixed(1)} MB / ${(total / 1024 ** 2).toFixed(1)} MB`,
              bytesDownloaded: received,
              totalBytes: total,
              percent: pct,
              imageSourceUrl: archive.url,
              expectedSha1: archive.sha1,
            });
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          writeStream.end(() => resolve());
          writeStream.on('error', reject);
        });
      }
    }

    this.update({
      state: 'Verifying Image',
      detail: `Verifying SHA-1 integrity for ${label}...`,
      bytesDownloaded: archive.sizeBytes,
      totalBytes: archive.sizeBytes,
      percent: 100,
      expectedSha1: archive.sha1,
    });

    const actualSha1 = await computeFileSha1(destZipPath);
    if (actualSha1 !== archive.sha1) {
      fs.unlinkSync(destZipPath);
      throw new Error(
        `SHA-1 checksum mismatch for ${label}: expected ${archive.sha1}, got ${actualSha1}`
      );
    }

    this.update({ verifiedSha1: actualSha1 });
    return actualSha1;
  }

  /**
   * Ensures both the Android 13 system image and the official Google Emulator runtime
   * are present and verified on disk. Reuses existing valid files without re-downloading.
   */
  async ensureAssetsProvisioned(forceRetry = false): Promise<ProvisioningProgress> {
    if (this.inFlight && !forceRetry) {
      return this.inFlight;
    }

    const run = async (): Promise<ProvisioningProgress> => {
      const attempt = this.progress.attempt + 1;
      this.update({ attempt, error: null });

      try {
        // 1. Checking Environment
        this.setStage('Checking Environment', 'Inspecting host OS, non-KVM capability, and existing local cache.');
        fs.mkdirSync(appConfig.runtimeDir, { recursive: true });
        fs.mkdirSync(appConfig.runtimeImagesDir, { recursive: true });
        const cacheDir = resolveConfinedRuntimePath(appConfig.runtimeDir, 'cache');
        fs.mkdirSync(cacheDir, { recursive: true });

        const imgCheck = hasExtractedSystemImage(appConfig.runtimeImagesDir);
        const emuDir = resolveConfinedRuntimePath(appConfig.runtimeDir, 'emulator');
        const emuCheck = hasInstalledEmulator(emuDir);
        const adbCheck = resolveAdbBinaryPath();

        // 2. Checking System Requirements
        const diskStats = fs.statfsSync(process.cwd());
        const freeDiskBytes = Number(diskStats.bavail) * Number(diskStats.bsize);
        const reqs = evaluateSystemRequirements({
          freeDiskBytes,
          ramTotalBytes: os.totalmem(),
          cpuCores: os.cpus().length || 1,
          arch: os.arch(),
          platform: os.platform(),
          imageAlreadyExtracted: imgCheck.valid && emuCheck.valid,
        });

        this.setStage(
          'Checking System Requirements',
          reqs.ok
            ? `Host verified: ${os.cpus().length} vCPU, ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB RAM, ${(freeDiskBytes / 1024 ** 3).toFixed(1)} GB free disk (No-KVM TCG).`
            : reqs.reasons.join(' ')
        );
        if (!reqs.ok) {
          return this.setStage('Failed', reqs.reasons.join(' '));
        }

        // Fast path: reuse verified on-disk image, emulator & adb without network download
        if (imgCheck.valid && emuCheck.valid && adbCheck) {
          this.cachedSysImgDir = imgCheck.sysImgDir;
          this.cachedEmulatorBin = emuCheck.emulatorBin;
          this.cleanupCacheIfVerified(cacheDir);
          return this.setStage(
            'Preparing Virtual Machine',
            'Verified Android 13 (API 33) x86_64 image, ADB bridge, and software TCG emulator found on disk.',
            {
              imageCachedOnDisk: true,
              runtimeInstalledOnDisk: true,
              percent: 100,
            }
          );
        }

        // 3. Finding Android Image & Tools (from official Google SDK repository XML)
        this.setStage(
          'Finding Android Image',
          'Querying official Google Android SDK repository for Android 13 (API 33) x86_64...'
        );

        let imageArchive: ParsedRepoArchive | null = null;
        let emulatorArchive: ParsedRepoArchive | null = null;
        let platformToolsArchive: ParsedRepoArchive | null = null;

        if (!imgCheck.valid) {
          const sysImgXml = await fetchTextWithTimeout(GOOGLE_SYS_IMG_XML_URL);
          imageArchive = parseAndroidRepositoryXml(sysImgXml, TARGET_SYSTEM_IMAGE_PKG, `${GOOGLE_REPO_BASE_URL}sys-img/android/`);
          if (!imageArchive) {
            throw new Error(`Package "${TARGET_SYSTEM_IMAGE_PKG}" not found in official Google repository XML.`);
          }
        }

        if (!emuCheck.valid || !adbCheck) {
          const toolsXml = await fetchTextWithTimeout(GOOGLE_TOOLS_XML_URL);
          if (!emuCheck.valid) {
            emulatorArchive = parseAndroidRepositoryXml(toolsXml, TARGET_EMULATOR_PKG, GOOGLE_REPO_BASE_URL);
            if (!emulatorArchive) {
              throw new Error(`Package "${TARGET_EMULATOR_PKG}" not found in official Google repository XML.`);
            }
          }
          if (!adbCheck) {
            platformToolsArchive = parseAndroidRepositoryXml(toolsXml, TARGET_PLATFORM_TOOLS_PKG, GOOGLE_REPO_BASE_URL);
          }
        }

        // 4 & 5 & 6. Download, Verify SHA-1, and Extract Platform Tools (ADB) if missing
        if (!adbCheck && platformToolsArchive) {
          const ptZip = resolveConfinedRuntimePath(cacheDir, 'platform-tools-linux.zip');
          await this.downloadArchiveWithResume(platformToolsArchive, ptZip, 'Android SDK Platform Tools (ADB)');
          this.setStage('Extracting Image', 'Extracting Android SDK Platform Tools (adb)...');
          const sdkDir = resolveConfinedRuntimePath(appConfig.runtimeDir, 'sdk');
          fs.mkdirSync(sdkDir, { recursive: true });
          await execFileAsync('unzip', ['-q', '-o', ptZip, '-d', sdkDir], { timeout: 120_000 });
          const adbDest = resolveConfinedRuntimePath(sdkDir, 'platform-tools', 'adb');
          ensureExecutable(adbDest);
          if (fs.existsSync(ptZip)) fs.unlinkSync(ptZip);
        }

        // Download, Verify SHA-1, and Extract Emulator Runtime if missing
        if (!emuCheck.valid && emulatorArchive) {
          const emuZip = resolveConfinedRuntimePath(cacheDir, 'emulator-linux_x64.zip');
          const emuSha1 = await this.downloadArchiveWithResume(
            emulatorArchive,
            emuZip,
            'Android Emulator TCG Runtime'
          );
          this.setStage('Extracting Image', 'Extracting Android Emulator non-KVM TCG binaries...');
          const tmpExtract = resolveConfinedRuntimePath(appConfig.runtimeDir, `emu-tmp-${Date.now()}`);
          fs.mkdirSync(tmpExtract, { recursive: true });
          await execFileAsync('unzip', ['-q', '-o', emuZip, '-d', tmpExtract], { timeout: 180_000 });
          const extractedEmuDir = path.join(tmpExtract, 'emulator');
          if (!fs.existsSync(extractedEmuDir)) {
            fs.rmSync(tmpExtract, { recursive: true, force: true });
            throw new Error('Emulator archive did not extract expected emulator/ directory.');
          }
          fs.rmSync(emuDir, { recursive: true, force: true });
          fs.renameSync(extractedEmuDir, emuDir);
          fs.rmSync(tmpExtract, { recursive: true, force: true });
          ensureEmulatorPermissions(emuDir);
          fs.writeFileSync(
            resolveConfinedRuntimePath(emuDir, '.verified.json'),
            JSON.stringify({ url: emulatorArchive.url, sha1: emuSha1, verifiedAt: new Date().toISOString() }, null, 2)
          );
          if (fs.existsSync(emuZip)) fs.unlinkSync(emuZip);
        }

        // Download, Verify SHA-1, and Extract Android 13 System Image if missing
        if (!imgCheck.valid && imageArchive) {
          const imgZip = resolveConfinedRuntimePath(cacheDir, 'x86_64-33_r02.zip');
          const imgSha1 = await this.downloadArchiveWithResume(
            imageArchive,
            imgZip,
            'Android 13 (API 33) System Image'
          );
          this.setStage('Extracting Image', 'Extracting Android 13 x86_64 disk images...');
          const targetExtractDir = resolveConfinedRuntimePath(appConfig.runtimeImagesDir, 'android-33');
          fs.mkdirSync(targetExtractDir, { recursive: true });
          await execFileAsync('unzip', ['-q', '-o', imgZip, '-d', targetExtractDir], { timeout: 300_000 });
          const verifiedCheck = hasExtractedSystemImage(appConfig.runtimeImagesDir);
          if (!verifiedCheck.valid || !verifiedCheck.sysImgDir) {
            throw new Error('Extracted Android 13 image is missing required kernel/system partitions.');
          }
          fs.writeFileSync(
            resolveConfinedRuntimePath(verifiedCheck.sysImgDir, '.verified.json'),
            JSON.stringify({ url: imageArchive.url, sha1: imgSha1, verifiedAt: new Date().toISOString() }, null, 2)
          );
          if (fs.existsSync(imgZip)) fs.unlinkSync(imgZip);
        }

        const finalImg = hasExtractedSystemImage(appConfig.runtimeImagesDir);
        const finalEmu = hasInstalledEmulator(emuDir);
        this.cachedSysImgDir = finalImg.sysImgDir;
        this.cachedEmulatorBin = finalEmu.emulatorBin;

        if (!finalImg.valid || !finalEmu.valid) {
          throw new Error('Provisioning finished extraction, but required image or emulator binaries remain incomplete.');
        }

        this.cleanupCacheIfVerified(cacheDir);
        return this.setStage(
          'Preparing Virtual Machine',
          'Android 13 image and non-KVM emulator runtime verified and ready for VM setup.',
          {
            imageCachedOnDisk: true,
            runtimeInstalledOnDisk: true,
            percent: 100,
          }
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Provisioning failed.';
        return this.setStage('Failed', message);
      } finally {
        this.inFlight = null;
      }
    };

    this.inFlight = run();
    return this.inFlight;
  }

  private cleanupCacheIfVerified(cacheDir: string): void {
    try {
      if (!fs.existsSync(cacheDir)) return;
      for (const entry of fs.readdirSync(cacheDir)) {
        if (entry.endsWith('.tmp') || entry.endsWith('.zip')) {
          const p = resolveConfinedRuntimePath(cacheDir, entry);
          fs.unlinkSync(p);
        }
      }
    } catch {
      // Non-fatal cache cleanup
    }
  }
}

export const provisioningService = new ProvisioningService();
