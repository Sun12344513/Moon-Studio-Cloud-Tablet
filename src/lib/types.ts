export type RuntimeStatus =
  | 'available'
  | 'booting'
  | 'unavailable'
  | 'boot_failed'
  | 'insufficient_resources';

export type StreamStatus =
  | 'idle'
  | 'connecting'
  | 'streaming'
  | 'disconnected'
  | 'webrtc_failed';

export type PerformanceMode =
  | 'balanced'
  | 'smooth'
  | 'low_bandwidth'
  | 'high_quality';

export type ScalingMode = 'fit' | 'original' | 'adaptive';

export type InputMode = 'touch' | 'multi_touch' | 'mouse';

export type ErrorStateCode =
  | 'ANDROID_RUNTIME_UNAVAILABLE'
  | 'DEVICE_BOOT_FAILURE'
  | 'STREAM_DISCONNECTED'
  | 'WEBRTC_CONNECTION_FAILURE'
  | 'TOUCH_CONTROLLER_FAILURE'
  | 'FILE_UPLOAD_FAILURE'
  | 'INSUFFICIENT_RESOURCES'
  | 'GUEST_SESSION_EXPIRED'
  | 'SERVER_UNAVAILABLE';

export type ProvisioningState =
  | 'Checking Environment'
  | 'Checking System Requirements'
  | 'Finding Android Image'
  | 'Downloading Android Image'
  | 'Verifying Image'
  | 'Extracting Image'
  | 'Preparing Virtual Machine'
  | 'Installing Runtime'
  | 'Booting Android'
  | 'Starting Video Stream'
  | 'Ready'
  | 'Failed';

export interface ProvisioningProgress {
  state: ProvisioningState;
  detail: string;
  bytesDownloaded: number;
  totalBytes: number;
  percent: number | null;
  imageSourceUrl: string | null;
  expectedSha1: string | null;
  verifiedSha1: string | null;
  imageCachedOnDisk: boolean;
  runtimeInstalledOnDisk: boolean;
  error: string | null;
  updatedAt: number;
  attempt: number;
}

export interface ServiceStatuses {
  websiteOnline: boolean;
  backendOnline: boolean;
  androidImageAvailable: boolean;
  androidRuntimeInstalled: boolean;
  androidRuntimeReady: boolean;
  androidDeviceBooted: boolean;
  webrtcConnected: boolean;
  streamingConnected: boolean;
  androidDeviceReady: boolean;
}

export interface NetworkInterfaceSummary {
  name: string;
  family: string;
  internal: boolean;
}

export interface EnvironmentDiagnostics {
  detectedAt: number;
  operatingSystem: string;
  platform: string;
  kernelRelease: string;
  architecture: string;
  timezone: string;
  cpuModel: string;
  cpuCores: number;
  ramTotalBytes: number;
  ramAvailableBytes: number;
  storageTotalBytes: number;
  storageAvailableBytes: number;
  networkInterfaces: NetworkInterfaceSummary[];
  activePort: number;
  containerRestricted: boolean;
  containerRuntimeHint: string;
  privilegedAccess: boolean;
  noKvmPolicyEnforced: true;
  hardwareAccelerationAvailable: boolean;
  recommendedArchitecture: 'remote_adb_webrtc' | 'qemu_tcg_software' | 'default_diagnostic_mode';
}

export interface PublicAppConfig {
  appName: string;
  appEnv: string;
  guestAccountEnabled: boolean;
  guestExpirationDays: number;
  loginEnabled: boolean;
  registrationEnabled: boolean;
  deviceName: string;
  androidVersion: string;
  streamingEnabled: boolean;
  streamingMode: string;
  streamingDefaultQuality: PerformanceMode;
  fileUploadEnabled: boolean;
  screenRecordingEnabled: boolean;
  multiTouchEnabled: boolean;
  operatingMode: 'default_mode' | 'configured_remote_node';
}

export interface DeviceSpec {
  id: string;
  model: string;
  manufacturer: string;
  osName: string;
  androidVersion: string;
  apiLevel: number;
  architecture: string;
  displayWidth: number;
  displayHeight: number;
  dpi: number;
  aspectRatioLabel: string;
  multiTouchMaxPointers: number;
  status: 'available' | 'coming_soon' | 'unavailable';
  notes: string;
}

export interface FutureOsConfig {
  id: string;
  name: string;
  deviceProfile: string;
  version: string;
  status: 'coming_soon' | 'unavailable';
  reason: string;
}

export interface GuestAccount {
  guestId: string;
  displayName: string;
  createdAt: number;
  expiresAt: number;
  deviceProfileId: string;
}

export interface GuestSession {
  sessionId: string;
  guestId: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  userAgent: string;
  revoked: boolean;
}

export interface RuntimeProbeResult {
  checkedAt: number;
  runtimeStatus: RuntimeStatus;
  streamStatus: StreamStatus;
  serviceStatuses: ServiceStatuses;
  environment: EnvironmentDiagnostics;
  runtimeProvisioned: boolean;
  webrtcSignalingReady: boolean;
  touchControllerReady: boolean;
  adbDaemonRunning: boolean;
  androidImagePrepared: boolean;
  webrtcProducerConnected: boolean;
  adbAvailable: boolean;
  scrcpyAvailable: boolean;
  qemuTcgAvailable: boolean;
  ffmpegAvailable: boolean;
  remoteAdbConfigured: boolean;
  remoteWebRtcConfigured: boolean;
  hardwareAccelerationAvailable: boolean;
  noKvmPolicyEnforced: true;
  adbDeviceSerial: string | null;
  androidBootCompleted: boolean;
  errorCode: ErrorStateCode | null;
  diagnosticMessage: string;
  requiredInfrastructure: string[];
  provisioning?: ProvisioningProgress;
}

export interface SystemTelemetry {
  timestamp: number;
  cpuUtilizationPct: number;
  cpuCores: number;
  loadAvg1m: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  ramAvailableBytes: number;
  ramUtilizationPct: number;
  storageUsedBytes: number;
  storageTotalBytes: number;
  storageUtilizationPct: number;
  networkStatus: 'online' | 'degraded' | 'offline';
  networkThroughputKbps: number;
  streamingBitrateKbps: number;
  frameRate: number;
  averageLatencyMs: number;
  droppedFrames: number;
  activeSessionCount: number;
  performanceMode: PerformanceMode;
  hardwareAcceleration: boolean;
}

export interface StreamModeProfile {
  mode: PerformanceMode;
  label: string;
  description: string;
  targetBitrateKbps: number;
  targetFps: number;
  resolutionScale: number;
  encoderPreference: string;
}

export interface UploadedFileRecord {
  fileId: string;
  guestId: string;
  originalName: string;
  mimeType: string;
  detectedType: string;
  sizeBytes: number;
  uploadedAt: number;
  apkVerified?: boolean;
  lastInstallStatus?: 'not_installed' | 'installed' | 'failed';
  lastInstallMessage?: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: number;
  category: 'session' | 'device' | 'stream' | 'file' | 'touch' | 'security';
  action: string;
  detail: string;
  status: 'ok' | 'warning' | 'error';
}

export interface SystemLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  source: 'runtime' | 'webrtc' | 'touch' | 'auth' | 'storage' | 'adb';
  message: string;
}

export interface ScreenShakeConfig {
  enabled: boolean;
  intensityPx: number;
  durationMs: number;
}

export interface RecordingState {
  status: 'idle' | 'recording' | 'paused' | 'stopped';
  quality: '720p' | '1080p' | 'native';
  startedAt: number | null;
  elapsedMs: number;
  blobUrl: string | null;
  mimeType: string | null;
  sizeBytes: number;
}
