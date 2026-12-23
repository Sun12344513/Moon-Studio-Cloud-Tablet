import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEmulatorEnv, buildEmulatorLaunchArgs, type VmLaunchConfig } from './vmManager.ts';

const SAMPLE_CFG: VmLaunchConfig = {
  avdName: 'moon_galaxy_tab_s7_plus',
  sdkRoot: '/app/applet/data/runtime/sdk',
  avdHome: '/app/applet/data/runtime/avd',
  emulatorBin: '/app/applet/data/runtime/emulator/emulator',
  sysImgDir: '/app/applet/data/runtime/images/android-33/x86_64',
  grpcPort: 8554,
  consolePort: 5554,
  ramMb: 2048,
  cpuCores: 4,
  displayWidth: 2800,
  displayHeight: 1752,
  dpi: 266,
  useQuickBootSnapshot: false,
};

test('buildEmulatorLaunchArgs enforces strict zero-KVM TCG flags', () => {
  const args = buildEmulatorLaunchArgs(SAMPLE_CFG);
  assert.equal(args.includes('-accel'), true);
  assert.equal(args[args.indexOf('-accel') + 1], 'off');
  assert.equal(args.includes('-gpu'), true);
  assert.equal(args[args.indexOf('-gpu') + 1], 'swiftshader_indirect');
  assert.equal(args.includes('-no-window'), true);
  assert.equal(args.includes('-screen'), true);
  assert.equal(args[args.indexOf('-screen') + 1], 'multi-touch');
  assert.equal(args.includes('-grpc'), true);
  assert.equal(args[args.indexOf('-grpc') + 1], '8554');
  assert.equal(args.includes('-no-snapshot'), true);

  const joined = args.join(' ');
  assert.equal(joined.includes('kvm'), false);
});

test('buildEmulatorEnv sets ANDROID_I_WANT_MY_TCG and isolated SDK/AVD paths', () => {
  const env = buildEmulatorEnv(SAMPLE_CFG);
  assert.equal(env.ANDROID_I_WANT_MY_TCG, 'yes');
  assert.equal(env.ANDROID_SDK_ROOT, SAMPLE_CFG.sdkRoot);
  assert.equal(env.ANDROID_AVD_HOME, SAMPLE_CFG.avdHome);
  assert.ok(env.LD_LIBRARY_PATH?.includes('/app/applet/data/runtime/emulator/lib64'));
});
