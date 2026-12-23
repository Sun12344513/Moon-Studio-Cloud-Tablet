import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  evaluateSystemRequirements,
  parseAndroidRepositoryXml,
  resolveConfinedRuntimePath,
  TARGET_EMULATOR_PKG,
  TARGET_SYSTEM_IMAGE_PKG,
  validateAllowedDownloadUrl,
} from './provisioningService.ts';

test('parseAndroidRepositoryXml parses Android 13 x86_64 image from official XML format', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<sdk:sdk-sys-img xmlns:sdk="http://schemas.android.com/sdk/android/repo/sys-img2/03">
  <remotePackage path="system-images;android-33;default;x86_64">
    <revision><major>2</major></revision>
    <uses-license ref="android-sdk-license"/>
    <archives>
      <archive>
        <complete>
          <size>694005732</size>
          <checksum type="sha1">d4698590184a21fe1e8754284130ad3006b5fc79</checksum>
          <url>x86_64-33_r02.zip</url>
        </complete>
      </archive>
    </archives>
  </remotePackage>
</sdk:sdk-sys-img>`;

  const parsed = parseAndroidRepositoryXml(
    sampleXml,
    TARGET_SYSTEM_IMAGE_PKG,
    'https://dl.google.com/android/repository/sys-img/android/'
  );
  assert.ok(parsed);
  assert.equal(parsed.url, 'https://dl.google.com/android/repository/sys-img/android/x86_64-33_r02.zip');
  assert.equal(parsed.sizeBytes, 694005732);
  assert.equal(parsed.sha1, 'd4698590184a21fe1e8754284130ad3006b5fc79');
  assert.equal(parsed.revision, '2.0.0');
  assert.equal(parsed.licenseId, 'android-sdk-license');
});

test('parseAndroidRepositoryXml selects Linux x64 archive for emulator package', () => {
  const sampleXml = `
<repository>
  <remotePackage path="emulator">
    <revision><major>37</major><minor>4</minor><micro>2</micro></revision>
    <uses-license ref="android-sdk-license"/>
    <archives>
      <archive>
        <complete><size>100</size><checksum type="sha1">aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</checksum><url>emu-win.zip</url></complete>
        <host-os>windows</host-os>
        <host-arch>x64</host-arch>
      </archive>
      <archive>
        <complete><size>353128373</size><checksum type="sha1">68cef99afee0bdc875acb671082cb75a46a4ab79</checksum><url>emulator-linux_x64-16982698.zip</url></complete>
        <host-os>linux</host-os>
        <host-arch>x64</host-arch>
      </archive>
    </archives>
  </remotePackage>
</repository>`;

  const parsed = parseAndroidRepositoryXml(sampleXml, TARGET_EMULATOR_PKG);
  assert.ok(parsed);
  assert.equal(parsed.url, 'https://dl.google.com/android/repository/emulator-linux_x64-16982698.zip');
  assert.equal(parsed.sha1, '68cef99afee0bdc875acb671082cb75a46a4ab79');
  assert.equal(parsed.revision, '37.4.2');
});

test('validateAllowedDownloadUrl enforces HTTPS and dl.google.com allowlist', () => {
  assert.equal(validateAllowedDownloadUrl('https://dl.google.com/android/repository/x86_64-33_r02.zip'), true);
  assert.equal(validateAllowedDownloadUrl('http://dl.google.com/android/repository/x86_64-33_r02.zip'), false);
  assert.equal(validateAllowedDownloadUrl('http://127.0.0.1:8080/evil.zip'), false);
  assert.equal(validateAllowedDownloadUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(validateAllowedDownloadUrl('https://example.com/android.zip'), false);
});

test('evaluateSystemRequirements validates resources without requiring KVM', () => {
  const pass = evaluateSystemRequirements({
    freeDiskBytes: 20 * 1024 ** 3,
    ramTotalBytes: 8 * 1024 ** 3,
    cpuCores: 4,
    arch: 'x64',
    platform: 'linux',
    imageAlreadyExtracted: false,
  });
  assert.equal(pass.ok, true);
  assert.equal(pass.reasons.length, 0);

  const lowDisk = evaluateSystemRequirements({
    freeDiskBytes: 500 * 1024 ** 2,
    ramTotalBytes: 8 * 1024 ** 3,
    cpuCores: 4,
    arch: 'x64',
    platform: 'linux',
    imageAlreadyExtracted: false,
  });
  assert.equal(lowDisk.ok, false);
  assert.ok(lowDisk.reasons[0].includes('disk'));
});

test('resolveConfinedRuntimePath blocks directory traversal outside runtime root', () => {
  const root = path.resolve(process.cwd(), 'data/runtime');
  assert.equal(
    resolveConfinedRuntimePath(root, 'images', 'android-33'),
    path.join(root, 'images', 'android-33')
  );
  assert.throws(() => resolveConfinedRuntimePath(root, '..', '..', 'etc', 'passwd'));
});
