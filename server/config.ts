import fs from 'node:fs';
import path from 'node:path';
import type { PerformanceMode, PublicAppConfig } from '../src/lib/types.ts';

export interface MoonStudioServerConfig extends PublicAppConfig {
  appPort: number;
  appHost: string;
  appTimezone: string;
  runtimeDir: string;
  runtimeImagesDir: string;
  adbAutoDiscoveryPorts: string[];
  webrtcSignalingMode: 'internal_ws' | 'external_url';
  remoteAdbHost: string;
  remoteAdbPort: string;
  remoteWebRtcSignalingUrl: string;
  noKvmPolicyEnforced: true;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RUNTIME_DIR = path.join(DATA_DIR, 'runtime');
const RUNTIME_IMAGES_DIR = path.join(RUNTIME_DIR, 'images');
const DEFAULT_CONFIG_FILE = path.join(DATA_DIR, 'moonstudio.config.json');

function parseBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === '') return fallback;
  return val.trim().toLowerCase() === 'true';
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseQuality(val: string | undefined, fallback: PerformanceMode): PerformanceMode {
  if (val === 'balanced' || val === 'smooth' || val === 'low_bandwidth' || val === 'high_quality') {
    return val;
  }
  return fallback;
}

export function resolveZeroConfig(env: NodeJS.ProcessEnv = process.env): MoonStudioServerConfig {
  let fileOverrides: Partial<PublicAppConfig> = {};
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(RUNTIME_IMAGES_DIR, { recursive: true });
    if (fs.existsSync(DEFAULT_CONFIG_FILE)) {
      const raw = fs.readFileSync(DEFAULT_CONFIG_FILE, 'utf8');
      fileOverrides = JSON.parse(raw) as Partial<PublicAppConfig>;
    } else {
      const defaultSnapshot: PublicAppConfig = {
        appName: 'Moon Studio',
        appEnv: 'production',
        guestAccountEnabled: true,
        guestExpirationDays: 30,
        loginEnabled: false,
        registrationEnabled: false,
        deviceName: 'Samsung Galaxy Tab S7+',
        androidVersion: '13',
        streamingEnabled: true,
        streamingMode: 'adaptive',
        streamingDefaultQuality: 'balanced',
        fileUploadEnabled: true,
        screenRecordingEnabled: true,
        multiTouchEnabled: true,
        operatingMode: 'default_mode',
      };
      fs.writeFileSync(DEFAULT_CONFIG_FILE, JSON.stringify(defaultSnapshot, null, 2), 'utf8');
    }
  } catch {
    // Never crash if disk config cannot be written/read; fall back to pure in-memory defaults
  }

  const remoteAdbHost = (env.ANDROID_ADB_HOST ?? '').trim();
  const remoteWebRtcSignalingUrl = (env.ANDROID_WEBRTC_SIGNALING_URL ?? '').trim();
  const configuredRemote = remoteAdbHost.length > 0 || remoteWebRtcSignalingUrl.length > 0;

  // AI Studio runtime always expects port 3000; honor PORT/APP_PORT when set, default 3000
  const appPort = parsePositiveInt(env.PORT || env.APP_PORT, 3000);

  return {
    appName: env.APP_NAME?.trim() || fileOverrides.appName || 'Moon Studio',
    appEnv: env.APP_ENV?.trim() || env.NODE_ENV?.trim() || fileOverrides.appEnv || 'production',
    appPort,
    appHost: env.APP_HOST?.trim() || '0.0.0.0',
    appTimezone: env.APP_TIMEZONE?.trim() || 'UTC',
    runtimeDir: RUNTIME_DIR,
    runtimeImagesDir: RUNTIME_IMAGES_DIR,
    adbAutoDiscoveryPorts: ['5555', '5557'],
    webrtcSignalingMode: remoteWebRtcSignalingUrl.length > 0 ? 'external_url' : 'internal_ws',
    guestAccountEnabled: parseBool(env.GUEST_ACCOUNT_ENABLED, fileOverrides.guestAccountEnabled ?? true),
    guestExpirationDays: parsePositiveInt(
      env.GUEST_ACCOUNT_EXPIRATION_DAYS,
      fileOverrides.guestExpirationDays ?? 30
    ),
    loginEnabled: parseBool(env.LOGIN_ENABLED, fileOverrides.loginEnabled ?? false),
    registrationEnabled: parseBool(env.REGISTRATION_ENABLED, fileOverrides.registrationEnabled ?? false),
    deviceName: env.ANDROID_DEVICE_NAME?.trim() || fileOverrides.deviceName || 'Samsung Galaxy Tab S7+',
    androidVersion: env.ANDROID_VERSION?.trim() || fileOverrides.androidVersion || '13',
    streamingEnabled: parseBool(env.STREAMING_ENABLED, fileOverrides.streamingEnabled ?? true),
    streamingMode: env.STREAMING_MODE?.trim() || fileOverrides.streamingMode || 'adaptive',
    streamingDefaultQuality: parseQuality(
      env.STREAMING_DEFAULT_QUALITY,
      fileOverrides.streamingDefaultQuality ?? 'balanced'
    ),
    fileUploadEnabled: parseBool(env.FILE_UPLOAD_ENABLED, fileOverrides.fileUploadEnabled ?? true),
    screenRecordingEnabled: parseBool(env.SCREEN_RECORDING_ENABLED, fileOverrides.screenRecordingEnabled ?? true),
    multiTouchEnabled: parseBool(env.MULTI_TOUCH_ENABLED, fileOverrides.multiTouchEnabled ?? true),
    remoteAdbHost,
    remoteAdbPort: (env.ANDROID_ADB_PORT ?? '5555').trim() || '5555',
    remoteWebRtcSignalingUrl,
    operatingMode: configuredRemote ? 'configured_remote_node' : 'default_mode',
    noKvmPolicyEnforced: true,
  };
}

export function getPublicAppConfig(cfg: MoonStudioServerConfig): PublicAppConfig {
  return {
    appName: cfg.appName,
    appEnv: cfg.appEnv,
    guestAccountEnabled: cfg.guestAccountEnabled,
    guestExpirationDays: cfg.guestExpirationDays,
    loginEnabled: cfg.loginEnabled,
    registrationEnabled: cfg.registrationEnabled,
    deviceName: cfg.deviceName,
    androidVersion: cfg.androidVersion,
    streamingEnabled: cfg.streamingEnabled,
    streamingMode: cfg.streamingMode,
    streamingDefaultQuality: cfg.streamingDefaultQuality,
    fileUploadEnabled: cfg.fileUploadEnabled,
    screenRecordingEnabled: cfg.screenRecordingEnabled,
    multiTouchEnabled: cfg.multiTouchEnabled,
    operatingMode: cfg.operatingMode,
  };
}

export const appConfig = resolveZeroConfig();
