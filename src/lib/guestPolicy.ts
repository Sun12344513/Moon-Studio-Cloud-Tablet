export const GUEST_LIFETIME_DAYS = 30;
export const GUEST_LIFETIME_MS = GUEST_LIFETIME_DAYS * 24 * 60 * 60 * 1000;
export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export interface RemainingLifetime {
  expired: boolean;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  percentRemaining: number;
  label: string;
}

export function computeGuestExpiration(createdAtMs: number, expirationDays = GUEST_LIFETIME_DAYS): number {
  const days = Number.isFinite(expirationDays) && expirationDays > 0 ? expirationDays : GUEST_LIFETIME_DAYS;
  return createdAtMs + days * 24 * 60 * 60 * 1000;
}

export function isGuestExpired(expiresAtMs: number, nowMs = Date.now()): boolean {
  return nowMs >= expiresAtMs;
}

export function formatRemainingLifetime(
  expiresAtMs: number,
  createdAtMs: number,
  nowMs = Date.now()
): RemainingLifetime {
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  const expired = remainingMs <= 0;
  const totalMs = Math.max(1, expiresAtMs - createdAtMs);
  const percentRemaining = Math.min(100, Math.max(0, Math.round((remainingMs / totalMs) * 100)));

  const totalMinutes = Math.floor(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const label = expired
    ? 'Expired'
    : `${days}d ${hours}h ${minutes}m remaining`;

  return {
    expired,
    remainingMs,
    days,
    hours,
    minutes,
    percentRemaining,
    label,
  };
}

export interface FileValidationResult {
  valid: boolean;
  detectedType: string;
  extension: string;
  isApk: boolean;
  reason?: string;
}

const ALLOWED_EXTENSIONS = new Set([
  'apk',
  'zip',
  'pdf',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'mp4',
  'json',
  'log',
]);

/**
 * Validates file upload by size, extension, AND actual leading magic bytes
 * so spoofed extensions are rejected or flagged accurately.
 */
export function inspectFileSignature(
  filename: string,
  sizeBytes: number,
  headerBytes: Uint8Array
): FileValidationResult {
  if (!filename || filename.trim().length === 0) {
    return { valid: false, detectedType: 'unknown', extension: '', isApk: false, reason: 'Filename is required.' };
  }

  if (sizeBytes <= 0) {
    return { valid: false, detectedType: 'empty', extension: '', isApk: false, reason: 'Empty files are not permitted.' };
  }

  if (sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
    return {
      valid: false,
      detectedType: 'oversized',
      extension: '',
      isApk: false,
      reason: `File exceeds the ${Math.round(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024))} MB limit.`,
    };
  }

  const ext = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      detectedType: 'unsupported',
      extension: ext,
      isApk: false,
      reason: `File type .${ext || 'unknown'} is not in the supported Moon Studio transfer allowlist.`,
    };
  }

  const startsWith = (sig: number[], offset = 0) =>
    headerBytes.length >= offset + sig.length &&
    sig.every((byte, idx) => headerBytes[offset + idx] === byte);

  // Magic-byte verification
  const isZipContainer = startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06]);
  const isPdf = startsWith([0x25, 0x50, 0x44, 0x46]); // %PDF
  const isPng = startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const isJpg = startsWith([0xff, 0xd8, 0xff]);
  const isMp4 = startsWith([0x66, 0x74, 0x79, 0x70], 4); // ....ftyp

  if (ext === 'apk') {
    if (!isZipContainer) {
      return {
        valid: false,
        detectedType: 'spoofed-apk',
        extension: ext,
        isApk: false,
        reason: 'File extension is .apk, but binary header does not match a valid ZIP/APK archive.',
      };
    }
    return { valid: true, detectedType: 'application/vnd.android.package-archive', extension: 'apk', isApk: true };
  }

  if (ext === 'zip') {
    if (!isZipContainer) {
      return {
        valid: false,
        detectedType: 'invalid-zip',
        extension: ext,
        isApk: false,
        reason: 'Invalid ZIP archive signature.',
      };
    }
    return { valid: true, detectedType: 'application/zip', extension: 'zip', isApk: false };
  }

  if (ext === 'pdf') {
    if (!isPdf) {
      return { valid: false, detectedType: 'invalid-pdf', extension: ext, isApk: false, reason: 'File does not carry a valid %PDF header.' };
    }
    return { valid: true, detectedType: 'application/pdf', extension: 'pdf', isApk: false };
  }

  if (ext === 'png') {
    if (!isPng) {
      return { valid: false, detectedType: 'invalid-png', extension: ext, isApk: false, reason: 'File does not carry a valid PNG signature.' };
    }
    return { valid: true, detectedType: 'image/png', extension: 'png', isApk: false };
  }

  if (ext === 'jpg' || ext === 'jpeg') {
    if (!isJpg) {
      return { valid: false, detectedType: 'invalid-jpeg', extension: ext, isApk: false, reason: 'File does not carry a valid JPEG signature.' };
    }
    return { valid: true, detectedType: 'image/jpeg', extension: ext, isApk: false };
  }

  if (ext === 'mp4') {
    if (!isMp4) {
      return { valid: false, detectedType: 'invalid-mp4', extension: ext, isApk: false, reason: 'File does not carry a valid ISO Base Media (MP4) header.' };
    }
    return { valid: true, detectedType: 'video/mp4', extension: 'mp4', isApk: false };
  }

  // Plain text / json / log: reject binary NUL bytes
  const hasNullByte = headerBytes.some((b) => b === 0x00);
  if (hasNullByte) {
    return {
      valid: false,
      detectedType: 'binary-disguised-as-text',
      extension: ext,
      isApk: false,
      reason: 'Text file contains unexpected binary null bytes.',
    };
  }

  return {
    valid: true,
    detectedType: ext === 'json' ? 'application/json' : 'text/plain',
    extension: ext,
    isApk: false,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
