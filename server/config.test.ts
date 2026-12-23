import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getPublicAppConfig, resolveZeroConfig } from './config.ts';
import { detectEnvironment } from './envDetector.ts';
import { androidRuntime } from './androidRuntime.ts';

test('resolveZeroConfig starts cleanly in Default Mode with empty environment', () => {
  const cfg = resolveZeroConfig({});
  assert.equal(cfg.appName, 'Moon Studio');
  assert.equal(cfg.guestAccountEnabled, true);
  assert.equal(cfg.guestExpirationDays, 30);
  assert.equal(cfg.loginEnabled, false);
  assert.equal(cfg.registrationEnabled, false);
  assert.equal(cfg.deviceName, 'Samsung Galaxy Tab S7+');
  assert.equal(cfg.androidVersion, '13');
  assert.equal(cfg.streamingEnabled, true);
  assert.equal(cfg.streamingDefaultQuality, 'balanced');
  assert.equal(cfg.operatingMode, 'default_mode');
  assert.equal(cfg.noKvmPolicyEnforced, true);

  const pub = getPublicAppConfig(cfg);
  assert.equal('remoteAdbHost' in pub, false);
});

test('detectEnvironment inspects host without KVM or privileged access', () => {
  const env = detectEnvironment({
    adbAvailable: false,
    qemuTcgAvailable: false,
    remoteAdbConfigured: false,
    remoteWebRtcConfigured: false,
  });
  assert.equal(env.noKvmPolicyEnforced, true);
  assert.equal(env.privilegedAccess, false);
  assert.ok(env.cpuCores >= 1);
  assert.ok(env.ramTotalBytes > 0);
  assert.equal(env.recommendedArchitecture, 'default_diagnostic_mode');
});

test('androidRuntime initialize provisions runtime manifest and internal services automatically without manual env vars', async () => {
  const probe = await androidRuntime.initialize();
  assert.equal(probe.noKvmPolicyEnforced, true);
  assert.equal(probe.runtimeProvisioned, true);
  assert.equal(probe.webrtcSignalingReady, true);
  assert.equal(probe.touchControllerReady, true);
  assert.equal(probe.serviceStatuses.websiteOnline, true);
  assert.equal(probe.serviceStatuses.backendOnline, true);
  assert.equal(typeof probe.serviceStatuses.androidImageAvailable, 'boolean');
  assert.equal(typeof probe.serviceStatuses.androidRuntimeInstalled, 'boolean');
  assert.equal(typeof probe.serviceStatuses.webrtcConnected, 'boolean');
  assert.equal(typeof probe.serviceStatuses.androidDeviceReady, 'boolean');
  assert.equal(probe.serviceStatuses.androidDeviceBooted, false);
  assert.equal(probe.serviceStatuses.streamingConnected, false);

  const manifestPath = path.resolve(process.cwd(), 'data/runtime/galaxy-tab-s7-plus-android-13.json');
  assert.equal(fs.existsSync(manifestPath), true);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    noKvmPolicyEnforced: boolean;
    internalWebRtcSignalingPath: string;
    androidVersion: string;
  };
  assert.equal(manifest.noKvmPolicyEnforced, true);
  assert.equal(manifest.internalWebRtcSignalingPath, '/ws');
  assert.equal(manifest.androidVersion, '13');

  assert.equal(probe.diagnosticMessage.includes('ANDROID_ADB_HOST'), false);
  assert.equal(probe.diagnosticMessage.includes('ANDROID_WEBRTC_SIGNALING_URL'), false);
});

test('codebase contains zero /dev/kvm or qemu-system-kvm references', () => {
  const filesToScan = [
    path.resolve(process.cwd(), 'server.ts'),
    path.resolve(process.cwd(), 'server/config.ts'),
    path.resolve(process.cwd(), 'server/envDetector.ts'),
    path.resolve(process.cwd(), 'server/androidRuntime.ts'),
    path.resolve(process.cwd(), 'server/provisioningService.ts'),
    path.resolve(process.cwd(), 'server/vmManager.ts'),
    path.resolve(process.cwd(), 'server/webrtcBridge.ts'),
    path.resolve(process.cwd(), 'server/wsServer.ts'),
    path.resolve(process.cwd(), 'src/components/AndroidStreamView.tsx'),
    path.resolve(process.cwd(), 'src/components/DashboardView.tsx'),
  ];
  for (const file of filesToScan) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('/dev/kvm'), false, `Found prohibited /dev/kvm in ${file}`);
    assert.equal(content.includes('qemu-system-kvm'), false, `Found prohibited qemu-system-kvm in ${file}`);
    assert.equal(content.includes('kvmAvailable'), false, `Found prohibited kvmAvailable in ${file}`);
  }
});
