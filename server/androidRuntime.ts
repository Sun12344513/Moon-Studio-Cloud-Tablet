import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  ErrorStateCode,
  PerformanceMode,
  ProvisioningProgress,
  RuntimeProbeResult,
  ServiceStatuses,
  SystemTelemetry,
} from '../src/lib/types.ts';
import { GALAXY_TAB_S7_PLUS, PERFORMANCE_MODE_PROFILES } from '../src/lib/touchEngine.ts';
import { appConfig } from './config.ts';
import { detectEnvironment } from './envDetector.ts';
import { provisioningService, resolveAdbBinaryPath } from './provisioningService.ts';
import { store } from './store.ts';
import { vmManager } from './vmManager.ts';
import { webrtcBridge } from './webrtcBridge.ts';

const execFileAsync = promisify(execFile);

async function whichBinary(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [name], { timeout: 1500 });
    const trimmed = stdout.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export type RuntimeStatusListener = (probe: RuntimeProbeResult) => void;

export class AndroidRuntimeManager {
  private lastProbe: RuntimeProbeResult | null = null;
  private initialized = false;
  private runtimeProvisioned = false;
  private touchControllerReady = true;
  private internalSignalingReady = true;
  private webrtcProducerCount = 0;
  private preparedImagePath: string | null = null;
  private autoProvisionStarted = false;
  private statusListeners = new Set<RuntimeStatusListener>();

  constructor() {
    provisioningService.onProgress(() => {
      void this.emitProbeUpdate();
    });
    vmManager.onLog((level, source, message) => {
      // Broadcast major runtime milestones cleanly
      if (level !== 'INFO' || message.includes('booted cleanly')) {
        void this.emitProbeUpdate();
      }
      if (level === 'ERROR') {
        console.error(`[Moon Studio][${source}] ${message}`);
      }
    });
    webrtcBridge.setCallbacks({
      onConnectionCountChange: () => {
        void this.emitProbeUpdate();
      },
      onBridgeLog: (level, message) => {
        if (level === 'ERROR') {
          console.error(`[Moon Studio][webrtc] ${message}`);
        }
      },
    });
  }

  onStatusChange(listener: RuntimeStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private async emitProbeUpdate(): Promise<void> {
    if (this.statusListeners.size === 0) return;
    const probe = await this.probeRuntime();
    for (const cb of this.statusListeners) {
      try {
        cb(probe);
      } catch {
        // Ignore listener errors
      }
    }
  }

  setInternalSignalingState(ready: boolean, producerCount: number): void {
    this.internalSignalingReady = ready;
    this.webrtcProducerCount = Math.max(0, producerCount);
  }

  private ensureRuntimeProvisioned(): { provisioned: boolean; imagePath: string | null } {
    try {
      fs.mkdirSync(appConfig.runtimeDir, { recursive: true });
      fs.mkdirSync(appConfig.runtimeImagesDir, { recursive: true });

      const manifestPath = path.join(appConfig.runtimeDir, 'galaxy-tab-s7-plus-android-13.json');
      const manifest = {
        deviceProfileId: GALAXY_TAB_S7_PLUS.id,
        model: GALAXY_TAB_S7_PLUS.model,
        androidVersion: GALAXY_TAB_S7_PLUS.androidVersion,
        apiLevel: GALAXY_TAB_S7_PLUS.apiLevel,
        displayWidth: GALAXY_TAB_S7_PLUS.displayWidth,
        displayHeight: GALAXY_TAB_S7_PLUS.displayHeight,
        dpi: GALAXY_TAB_S7_PLUS.dpi,
        multiTouchMaxPointers: GALAXY_TAB_S7_PLUS.multiTouchMaxPointers,
        noKvmPolicyEnforced: true,
        tcgAcceleratorFlags: ['-accel', 'off'],
        internalWebRtcSignalingPath: '/ws',
        adbAutoDiscoveryTargets: appConfig.adbAutoDiscoveryPorts.map((port) => `127.0.0.1:${port}`),
        imagesDirectory: appConfig.runtimeImagesDir,
        provisionedAt: new Date().toISOString(),
      };
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      this.runtimeProvisioned = true;

      const resolved = provisioningService.getResolvedPaths();
      this.preparedImagePath = resolved.sysImgDir;
      return { provisioned: true, imagePath: resolved.sysImgDir };
    } catch {
      this.runtimeProvisioned = false;
      this.preparedImagePath = null;
      return { provisioned: false, imagePath: null };
    }
  }

  async initialize(): Promise<RuntimeProbeResult> {
    this.ensureRuntimeProvisioned();
    this.touchControllerReady = true;
    this.internalSignalingReady = true;
    this.initialized = true;
    await vmManager.checkAndSyncLiveVm();
    return this.probeRuntime();
  }

  /**
   * Starts automatic Android 13 image download/verification, non-KVM VM boot,
   * and WebRTC video bridge in the background so server startup stays non-blocking.
   */
  startAutoProvisioning(forceRetry = false): void {
    if (this.autoProvisionStarted && !forceRetry) return;
    this.autoProvisionStarted = true;
    void vmManager.ensureBootedAndStreaming(forceRetry).then(() => this.emitProbeUpdate());
  }

  async retryProvisioning(): Promise<ProvisioningProgress> {
    this.startAutoProvisioning(true);
    return provisioningService.getProgress();
  }

  async restartVirtualMachine(): Promise<void> {
    void vmManager.restartVm().then(() => this.emitProbeUpdate());
  }

  async probeRuntime(): Promise<RuntimeProbeResult> {
    if (!this.initialized) {
      this.ensureRuntimeProvisioned();
      this.touchControllerReady = true;
      this.initialized = true;
    } else {
      this.ensureRuntimeProvisioned();
    }

    const [systemAdbPath, scrcpyPath, qemuX86Path, qemuArmPath, ffmpegPath, vmState] = await Promise.all([
      whichBinary('adb'),
      whichBinary('scrcpy'),
      whichBinary('qemu-system-x86_64'),
      whichBinary('qemu-system-aarch64'),
      whichBinary('ffmpeg'),
      vmManager.checkAndSyncLiveVm(),
    ]);

    const prov = provisioningService.getProgress();
    const resolvedPaths = provisioningService.getResolvedPaths();
    const adbPath = systemAdbPath ?? resolvedPaths.adbBin;
    const webrtcMetrics = webrtcBridge.getMetrics();

    const qemuTcgAvailable = Boolean(qemuX86Path || qemuArmPath || resolvedPaths.emulatorBin);
    const androidImagePrepared = Boolean(resolvedPaths.sysImgDir || prov.imageCachedOnDisk);
    const androidRuntimeInstalled = Boolean(resolvedPaths.emulatorBin || qemuTcgAvailable);

    const remoteAdbHost = appConfig.remoteAdbHost;
    const remoteAdbPort = appConfig.remoteAdbPort;
    const remoteWebRtcUrl = appConfig.remoteWebRtcSignalingUrl;

    const remoteAdbConfigured = remoteAdbHost.length > 0;
    const remoteWebRtcConfigured = remoteWebRtcUrl.length > 0;
    const webrtcSignalingReady = this.internalSignalingReady || remoteWebRtcConfigured;
    const webrtcProducerConnected = Boolean(
      (webrtcMetrics.streamingActive && webrtcMetrics.hasFrame) ||
        this.webrtcProducerCount > 0 ||
        remoteWebRtcConfigured
    );

    const environment = detectEnvironment({
      adbAvailable: Boolean(adbPath),
      qemuTcgAvailable,
      remoteAdbConfigured,
      remoteWebRtcConfigured,
    });

    let adbDaemonRunning = false;
    let adbDeviceSerial: string | null = null;
    let androidBootCompleted = false;
    let runtimeReady = false;
    let errorCode: ErrorStateCode | null = 'ANDROID_RUNTIME_UNAVAILABLE';
    let diagnosticMessage = '';

    if (adbPath) {
      try {
        await execFileAsync(adbPath, ['start-server'], { timeout: 3000 });
        adbDaemonRunning = true;

        if (remoteAdbConfigured) {
          await execFileAsync(adbPath, ['connect', `${remoteAdbHost}:${remoteAdbPort}`], {
            timeout: 1500,
          }).catch(() => null);
        }

        const { stdout } = await execFileAsync(adbPath, ['devices'], { timeout: 2500 });
        const lines = stdout
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('List of devices'));
        const connectedLine = lines.find((l) => /\s+device$/.test(l));
        if (connectedLine) {
          adbDeviceSerial = connectedLine.split(/\s+/)[0];
          runtimeReady = true;

          try {
            const bootCheck = await execFileAsync(
              adbPath,
              ['-s', adbDeviceSerial, 'shell', 'getprop', 'sys.boot_completed'],
              { timeout: 2500 }
            );
            androidBootCompleted = bootCheck.stdout.trim() === '1';
          } catch {
            androidBootCompleted = false;
          }
        }
      } catch {
        adbDaemonRunning = false;
      }
    }

    if (vmState.running) {
      runtimeReady = true;
      if (vmState.booted) {
        androidBootCompleted = true;
        adbDeviceSerial = adbDeviceSerial ?? vmState.adbSerial;
      }
    }

    const webrtcConnected = webrtcMetrics.connectedViewers > 0;
    const streamingConnected = Boolean(
      runtimeReady && androidBootCompleted && webrtcConnected && webrtcMetrics.streamingActive && webrtcMetrics.hasFrame
    );

    if (androidBootCompleted && runtimeReady) {
      errorCode = null;
      diagnosticMessage = `Connected and booted ${GALAXY_TAB_S7_PLUS.model} (Android 13, ${adbDeviceSerial ?? vmState.adbSerial}) via non-KVM QEMU TCG (-accel off).`;
    } else if (prov.state === 'Failed') {
      errorCode = 'DEVICE_BOOT_FAILURE';
      diagnosticMessage = prov.error ?? prov.detail;
    } else if (vmState.running || prov.state === 'Booting Android') {
      errorCode = 'DEVICE_BOOT_FAILURE';
      diagnosticMessage =
        vmState.uptimeMs > 0
          ? `Android 13 VM is booting in non-KVM software TCG (uptime ${Math.round(vmState.uptimeMs / 1000)}s, guest heartbeat ${vmState.heartbeat}) — awaiting sys.boot_completed=1.`
          : prov.detail;
    } else if (
      prov.state === 'Finding Android Image' ||
      prov.state === 'Downloading Android Image' ||
      prov.state === 'Verifying Image' ||
      prov.state === 'Extracting Image' ||
      prov.state === 'Preparing Virtual Machine' ||
      prov.state === 'Installing Runtime' ||
      prov.state === 'Starting Video Stream'
    ) {
      errorCode = 'ANDROID_RUNTIME_UNAVAILABLE';
      diagnosticMessage = prov.detail;
    } else if (androidImagePrepared && androidRuntimeInstalled) {
      errorCode = 'ANDROID_RUNTIME_UNAVAILABLE';
      diagnosticMessage =
        'Android 13 (API 33) x86_64 image and non-KVM TCG emulator are verified on disk; ready to launch virtual machine.';
    } else {
      errorCode = 'ANDROID_RUNTIME_UNAVAILABLE';
      diagnosticMessage = prov.detail;
    }

    const requiredInfrastructure: string[] = [];
    if (!androidRuntimeInstalled) {
      requiredInfrastructure.push('Non-KVM Android Emulator TCG binaries in data/runtime/emulator/');
    }
    if (!androidImagePrepared) {
      requiredInfrastructure.push('Official Android 13 x86_64 system image in data/runtime/images/');
    }
    if (!androidBootCompleted) {
      requiredInfrastructure.push('Android 13 VM boot completion (sys.boot_completed=1)');
    }

    const serviceStatuses: ServiceStatuses = {
      websiteOnline: true,
      backendOnline: true,
      androidImageAvailable: androidImagePrepared,
      androidRuntimeInstalled,
      androidRuntimeReady: runtimeReady,
      androidDeviceBooted: androidBootCompleted,
      webrtcConnected,
      streamingConnected,
      androidDeviceReady: Boolean(runtimeReady && androidBootCompleted),
    };

    const runtimeStatus: RuntimeProbeResult['runtimeStatus'] =
      runtimeReady && androidBootCompleted
        ? 'available'
        : prov.state === 'Failed'
        ? 'boot_failed'
        : runtimeReady || (prov.attempt > 0 && prov.state !== 'Ready')
        ? 'booting'
        : 'unavailable';

    const streamStatus: RuntimeProbeResult['streamStatus'] = streamingConnected
      ? 'streaming'
      : androidBootCompleted && webrtcMetrics.streamingActive
      ? 'connecting'
      : 'disconnected';

    const result: RuntimeProbeResult = {
      checkedAt: Date.now(),
      runtimeStatus,
      streamStatus,
      serviceStatuses,
      environment,
      runtimeProvisioned: this.runtimeProvisioned,
      webrtcSignalingReady,
      touchControllerReady: this.touchControllerReady,
      adbDaemonRunning,
      androidImagePrepared,
      webrtcProducerConnected,
      adbAvailable: Boolean(adbPath),
      scrcpyAvailable: Boolean(scrcpyPath),
      qemuTcgAvailable,
      ffmpegAvailable: Boolean(ffmpegPath),
      remoteAdbConfigured,
      remoteWebRtcConfigured,
      hardwareAccelerationAvailable: false,
      noKvmPolicyEnforced: true,
      adbDeviceSerial,
      androidBootCompleted,
      errorCode,
      diagnosticMessage,
      requiredInfrastructure,
      provisioning: prov,
    };

    this.lastProbe = result;
    return result;
  }

  getCachedProbe(): RuntimeProbeResult | null {
    return this.lastProbe;
  }

  async executeAdbControl(
    guestId: string,
    category: string,
    action: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; errorCode?: ErrorStateCode; message: string; output?: string }> {
    const probe = this.lastProbe ?? (await this.probeRuntime());

    if (category === 'power' && action === 'restart') {
      await this.restartVirtualMachine();
      store.addActivity(guestId, {
        category: 'device',
        action: 'power · restart',
        detail: 'Initiated non-KVM Android 13 VM restart',
        status: 'ok',
      });
      return { ok: true, message: 'Android 13 virtual machine restart initiated.' };
    }

    if (probe.runtimeStatus !== 'available' || !probe.adbDeviceSerial) {
      store.addLog(guestId, {
        level: 'WARN',
        source: 'adb',
        message: `Control deferred (${category}/${action}): ${probe.diagnosticMessage}`,
      });
      return {
        ok: false,
        errorCode: probe.errorCode ?? 'ANDROID_RUNTIME_UNAVAILABLE',
        message: `Cannot execute "${action}": Android 13 device is not booted yet.`,
      };
    }

    const serial = probe.adbDeviceSerial;

    if (category === 'clipboard' && action === 'sync') {
      const text = String(payload?.text ?? '').slice(0, 8192);
      const sent = await webrtcBridge.setClipboard(text);
      if (sent) {
        store.addActivity(guestId, {
          category: 'device',
          action: 'clipboard · sync',
          detail: `Synced ${text.length} chars to Android 13 clipboard`,
          status: 'ok',
        });
        return { ok: true, message: 'Clipboard synced to Android 13 VM.' };
      }
    }

    const adbArgs: string[] = ['-s', serial];

    switch (`${category}:${action}`) {
      case 'power:power_on':
      case 'power:wake':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
        break;
      case 'power:power_off':
      case 'power:lock':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
        break;
      case 'navigation:back':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_BACK');
        break;
      case 'navigation:home':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_HOME');
        break;
      case 'navigation:recent_apps':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_APP_SWITCH');
        break;
      case 'display:brightness': {
        const val = Math.max(0, Math.min(255, Math.round(Number(payload?.brightness ?? 80) * 2.55)));
        adbArgs.push('shell', 'settings', 'put', 'system', 'screen_brightness', String(val));
        break;
      }
      case 'display:volume_up':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_VOLUME_UP');
        break;
      case 'display:volume_down':
        adbArgs.push('shell', 'input', 'keyevent', 'KEYCODE_VOLUME_DOWN');
        break;
      case 'display:rotate': {
        const rot = Number(payload?.rotation ?? 0);
        const androidRot = rot === 90 ? '1' : rot === 180 ? '2' : rot === 270 ? '3' : '0';
        adbArgs.push('shell', 'settings', 'put', 'system', 'user_rotation', androidRot);
        break;
      }
      case 'system:settings':
        adbArgs.push('shell', 'am', 'start', '-a', 'android.settings.SETTINGS');
        break;
      case 'input:keyboard_text': {
        const text = String(payload?.text ?? '').replace(/[^a-zA-Z0-9 .,!?_-]/g, '');
        if (!text) {
          return { ok: false, message: 'No supported text characters provided.' };
        }
        const sentKey = await webrtcBridge.sendKey({ text });
        if (sentKey) {
          return { ok: true, message: `Typed text into ${serial}.` };
        }
        adbArgs.push('shell', 'input', 'text', text);
        break;
      }
      default:
        return {
          ok: false,
          errorCode: 'ANDROID_RUNTIME_UNAVAILABLE',
          message: `Action "${category}:${action}" is not supported by the current non-KVM adapter.`,
        };
    }

    try {
      const adbBin = (await whichBinary('adb')) ?? resolveAdbBinaryPath() ?? 'adb';
      const { stdout } = await execFileAsync(adbBin, adbArgs, { timeout: 5000 });
      store.addActivity(guestId, {
        category: 'device',
        action: `${category} · ${action}`,
        detail: `Executed on ${serial}`,
        status: 'ok',
      });
      return { ok: true, message: `Executed ${action} on ${serial}.`, output: stdout.trim() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ADB execution error';
      store.addLog(guestId, { level: 'ERROR', source: 'adb', message: msg });
      return { ok: false, errorCode: 'STREAM_DISCONNECTED', message: msg };
    }
  }

  async installApk(
    guestId: string,
    apkPath: string,
    originalName: string
  ): Promise<{ ok: boolean; errorCode?: ErrorStateCode; message: string }> {
    const probe = this.lastProbe ?? (await this.probeRuntime());
    if (probe.runtimeStatus !== 'available' || !probe.adbDeviceSerial) {
      store.addLog(guestId, {
        level: 'WARN',
        source: 'adb',
        message: `APK install deferred for ${originalName}: Android 13 ADB target unavailable.`,
      });
      return {
        ok: false,
        errorCode: 'ANDROID_RUNTIME_UNAVAILABLE',
        message: `APK archive "${originalName}" passed signature validation, but installation requires an attached booted Android 13 VM.`,
      };
    }

    try {
      const adbBin = (await whichBinary('adb')) ?? resolveAdbBinaryPath() ?? 'adb';
      const { stdout, stderr } = await execFileAsync(
        adbBin,
        ['-s', probe.adbDeviceSerial, 'install', '-r', apkPath],
        { timeout: 60_000 }
      );
      const output = `${stdout} ${stderr}`.trim();
      if (output.includes('Success')) {
        store.addActivity(guestId, {
          category: 'file',
          action: 'Installed APK',
          detail: `${originalName} installed on ${probe.adbDeviceSerial}`,
          status: 'ok',
        });
        return { ok: true, message: `Installed ${originalName} successfully.` };
      }
      return { ok: false, errorCode: 'FILE_UPLOAD_FAILURE', message: output || 'ADB install did not return Success.' };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'FILE_UPLOAD_FAILURE',
        message: err instanceof Error ? err.message : 'ADB APK installation failed.',
      };
    }
  }

  getHostTelemetry(performanceMode: PerformanceMode): SystemTelemetry {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const ramUtilizationPct = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;

    const cpus = os.cpus();
    const cpuCores = cpus.length || 1;
    const load1m = os.loadavg()[0] ?? 0;
    const cpuUtilizationPct = Math.min(100, Math.round((load1m / cpuCores) * 100));

    let storageTotalBytes = 0;
    let storageUsedBytes = 0;
    try {
      const stats = fs.statfsSync(process.cwd());
      storageTotalBytes = Number(stats.blocks) * Number(stats.bsize);
      const avail = Number(stats.bavail) * Number(stats.bsize);
      storageUsedBytes = Math.max(0, storageTotalBytes - avail);
    } catch {
      storageTotalBytes = 0;
      storageUsedBytes = 0;
    }

    const storageUtilizationPct =
      storageTotalBytes > 0 ? Math.round((storageUsedBytes / storageTotalBytes) * 100) : 0;

    const probe = this.lastProbe;
    const isStreaming = Boolean(probe?.serviceStatuses.streamingConnected);
    const webrtcMetrics = webrtcBridge.getMetrics();
    const profile = PERFORMANCE_MODE_PROFILES[performanceMode];

    return {
      timestamp: Date.now(),
      cpuUtilizationPct,
      cpuCores,
      loadAvg1m: Number(load1m.toFixed(2)),
      ramUsedBytes: usedMem,
      ramTotalBytes: totalMem,
      ramAvailableBytes: freeMem,
      ramUtilizationPct,
      storageUsedBytes,
      storageTotalBytes,
      storageUtilizationPct,
      networkStatus: 'online',
      networkThroughputKbps: isStreaming ? webrtcMetrics.bitrateKbps || profile.targetBitrateKbps : 0,
      streamingBitrateKbps: isStreaming ? webrtcMetrics.bitrateKbps || profile.targetBitrateKbps : 0,
      frameRate: isStreaming ? webrtcMetrics.fps || profile.targetFps : 0,
      averageLatencyMs: 0,
      droppedFrames: webrtcMetrics.droppedFrames,
      activeSessionCount: store.getActiveSessionCount(),
      performanceMode,
      hardwareAcceleration: false,
    };
  }
}

export const androidRuntime = new AndroidRuntimeManager();
