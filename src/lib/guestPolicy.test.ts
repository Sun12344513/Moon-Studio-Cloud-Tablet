import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_LIFETIME_MS,
  computeGuestExpiration,
  formatRemainingLifetime,
  inspectFileSignature,
  isGuestExpired,
} from './guestPolicy.ts';

test('30-day guest expiration logic calculates and enforces expiration accurately', () => {
  const created = 1_700_000_000_000;
  const expires = computeGuestExpiration(created);
  assert.equal(expires - created, GUEST_LIFETIME_MS);

  assert.equal(isGuestExpired(expires, created + 1000), false);
  assert.equal(isGuestExpired(expires, expires), true);
  assert.equal(isGuestExpired(expires, expires + 5000), true);

  const half = formatRemainingLifetime(expires, created, created + GUEST_LIFETIME_MS / 2);
  assert.equal(half.expired, false);
  assert.equal(half.days, 15);
  assert.equal(half.percentRemaining, 50);

  const done = formatRemainingLifetime(expires, created, expires + 1000);
  assert.equal(done.expired, true);
  assert.equal(done.label, 'Expired');
});

test('inspectFileSignature validates real magic bytes and rejects spoofed extensions', () => {
  // Valid APK (ZIP header PK\x03\x04)
  const validApk = inspectFileSignature(
    'demo-app.apk',
    1024,
    new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
  );
  assert.equal(validApk.valid, true);
  assert.equal(validApk.isApk, true);

  // Spoofed APK (plain text renamed to .apk)
  const spoofedApk = inspectFileSignature(
    'evil.apk',
    256,
    new Uint8Array([0x23, 0x21, 0x2f, 0x62, 0x69, 0x6e])
  );
  assert.equal(spoofedApk.valid, false);
  assert.equal(spoofedApk.detectedType, 'spoofed-apk');

  // Valid PNG
  const validPng = inspectFileSignature(
    'screen.png',
    2048,
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  );
  assert.equal(validPng.valid, true);
  assert.equal(validPng.detectedType, 'image/png');

  // Oversized file rejected
  const oversized = inspectFileSignature(
    'big.mp4',
    100 * 1024 * 1024,
    new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70])
  );
  assert.equal(oversized.valid, false);
});
