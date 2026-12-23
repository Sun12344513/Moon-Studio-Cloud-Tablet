import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProvisioningProgress } from '../src/lib/types.ts';
import { GALAXY_TAB_S7_PLUS } from '../src/lib/touchEngine.ts';
import { appConfig } from './config.ts';
import { provisioningService, resolveAdbBinaryPath, resolveConfinedRuntimePath } from './provisioningService.ts';
import { webrtcBridge } from './webrtcBridge.ts';

const execFileAsync = promisify(execFile);

export const AVD_NAME = 'moon_galaxy_tab_s7_plus';
export const DEFAULT_GRPC_PORT = 8554;
export const DEFAULT_CONSOLE_PORT = 5554;
export const DEFAULT_ADB_SERIAL = `emulator-${DEFAULT_CONSOLE_PORT}`;

export interface VmRuntimeState {
  running: boolean;
  booting: boolean;
  booted: boolean;
  attachedExternal: boolean;
  pid: number | null;
  adbSerial: string;
  grpcPort: number;
  consolePort: number;
  uptimeMs: number;
  heartbeat: number;
  lastError: string | null;
  startedAt: number | null;
  bootCompletedAt: number | null;
}

export interface VmLaunchConfig {
  avdName: string;
  sdkRoot: string;
  avdHome: string;
  emulatorBin: string;
  sysImgDir: string;
  grpcPort: number;
  consolePort: number;
  ramMb: number;
  cpuCores: number;
  displayWidth: number;
  displayHeight: number;
  dpi: number;
  useQuickBootSnapshot: boolean;
}

export function buildEmulatorLaunchArgs(cfg: VmLaunchConfig): string[] {
  const args = [
    '-avd',
    cfg.avdName,
    '-no-window',
    '-accel',
    'off',
    '-gpu',
    'swiftshader_indirect',
    '-screen',
    'multi-touch',
    '-no-audio',
    '-no-boot-anim',
    '-grpc',
    String(cfg.grpcPort),
    '-port',
    String(cfg.consolePort),
  ];
  if (!cfg.useQuickBootSnapshot) {
    args.push('-no-snapshot');
  }
  return args;
}

export function buildEmulatorEnv(
  cfg: Pick<VmLaunchConfig, 'sdkRoot' | 'avdHome'> & { emulatorBin?: string }
): NodeJS.ProcessEnv {
  const emulatorDir = cfg.emulatorBin
    ? path.dirname(cfg.emulatorBin)
    : path.resolve(path.dirname(cfg.sdkRoot), 'emulator');
  const libPaths = [
    path.join(emulatorDir, 'lib64'),
    path.join(emulatorDir, 'lib64', 'qt', 'lib'),
    path.join(emulatorDir, 'lib64', 'gles_swiftshader'),
    path.join(emulatorDir, 'lib64', 'vulkan'),
  ];
  const existingLd = process.env.LD_LIBRARY_PATH ? `:${process.env.LD_LIBRARY_PATH}` : '';

  return {
    ...process.env,
    ANDROID_I_WANT_MY_TCG: 'yes',
    ANDROID_HOME: cfg.sdkRoot,
    ANDROID_SDK_ROOT: cfg.sdkRoot,
    ANDROID_AVD_HOME: cfg.avdHome,
    ANDROID_USER_HOME: cfg.avdHome,
    LD_LIBRARY_PATH: `${libPaths.join(':')}${existingLd}`,
  };
}

export class AndroidVmManager {
  private childProc: ChildProcess | null = null;
  private bootPromise: Promise<boolean> | null = null;
  private bootCancelled = false;
  private state: VmRuntimeState = {
    running: false,
    booting: false,
    booted: false,
    attachedExternal: false,
    pid: null,
    adbSerial: DEFAULT_ADB_SERIAL,
    grpcPort: DEFAULT_GRPC_PORT,
    consolePort: DEFAULT_CONSOLE_PORT,
    uptimeMs: 0,
    heartbeat: 0,
    lastError: null,
    startedAt: null,
    bootCompletedAt: null,
  };

  private logListeners = new Set<(level: 'INFO' | 'WARN' | 'ERROR', source: 'runtime' | 'adb', message: string) => void>();

  constructor() {
    const cleanup = () => {
      void this.stopVm(false);
    };
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
  }

  onLog(cb: (level: 'INFO' | 'WARN' | 'ERROR', source: 'runtime' | 'adb', message: string) => void): () => void {
    this.logListeners.add(cb);
    return () => {
      this.logListeners.delete(cb);
    };
  }

  private emitLog(level: 'INFO' | 'WARN' | 'ERROR', source: 'runtime' | 'adb', message: string): void {
    for (const cb of this.logListeners) {
      try {
        cb(level, source, message);
      } catch {
        // Ignore listener failures
      }
    }
  }

  getState(): VmRuntimeState {
    return { ...this.state };
  }

  async prepareAvdWorkspace(sysImgDir: string): Promise<VmLaunchConfig> {
    const { emulatorBin } = provisioningService.getResolvedPaths();
    if (!emulatorBin) {
      throw new Error('Android Emulator binary is not installed in data/runtime/emulator.');
    }

    const sdkRoot = resolveConfinedRuntimePath(appConfig.runtimeDir, 'sdk');
    const avdHome = resolveConfinedRuntimePath(appConfig.runtimeDir, 'avd');
    const avdDir = resolveConfinedRuntimePath(avdHome, `${AVD_NAME}.avd`);
    const sysImgLinkParent = resolveConfinedRuntimePath(sdkRoot, 'system-images', 'android-33', 'default');
    const sysImgLink = path.join(sysImgLinkParent, 'x86_64');
    const platformToolsDir = resolveConfinedRuntimePath(sdkRoot, 'platform-tools');
    const platformsDir = resolveConfinedRuntimePath(sdkRoot, 'platforms');

    fs.mkdirSync(platformToolsDir, { recursive: true });
    fs.mkdirSync(platformsDir, { recursive: true });
    fs.mkdirSync(sysImgLinkParent, { recursive: true });
    fs.mkdirSync(avdDir, { recursive: true });

    // Ensure SDK platform-tools/adb exists (either extracted by ProvisioningService or symlinked from host)
    const adbDest = path.join(platformToolsDir, 'adb');
    if (!fs.existsSync(adbDest)) {
      const sysAdb = resolveAdbBinaryPath();
      if (sysAdb && sysAdb !== adbDest) {
        try {
          if (fs.lstatSync(adbDest)) fs.unlinkSync(adbDest);
        } catch {
          // Missing symlink is expected on first run
        }
        fs.symlinkSync(sysAdb, adbDest);
      }
    }

    // Link verified Android 13 x86_64 system image directory
    try {
      if (fs.lstatSync(sysImgLink)) fs.unlinkSync(sysImgLink);
    } catch {
      // Expected on first run
    }
    fs.symlinkSync(sysImgDir, sysImgLink);

    const avdIniPath = resolveConfinedRuntimePath(avdHome, `${AVD_NAME}.ini`);
    fs.writeFileSync(
      avdIniPath,
      [
        'avd.ini.encoding=UTF-8',
        `path=${avdDir}`,
        `path.rel=avd/${AVD_NAME}.avd`,
        'target=android-33',
        '',
      ].join('\n'),
      'utf8'
    );

    // Clear stale QEMU locks left by an unclean container kill
    for (const lockName of ['hardware-qemu.ini.lock', 'multiinstance.lock', 'userdata-qemu.img.lock', 'cache.img.lock']) {
      const lockPath = path.join(avdDir, lockName);
      if (fs.existsSync(lockPath)) {
        fs.rmSync(lockPath, { force: true });
      }
    }

    const configIniPath = path.join(avdDir, 'config.ini');
    if (!fs.existsSync(configIniPath)) {
      // Remove stale hardware-qemu.ini only when recreating config.ini
      const hwIni = path.join(avdDir, 'hardware-qemu.ini');
      if (fs.existsSync(hwIni)) fs.unlinkSync(hwIni);

      fs.writeFileSync(
        configIniPath,
        [
          `AvdId=${AVD_NAME}`,
          'abi.type=x86_64',
          `avd.ini.displayname=${GALAXY_TAB_S7_PLUS.model}`,
          'hw.cpu.arch=x86_64',
          'hw.cpu.ncore=4',
          'hw.ramSize=2048',
          'hw.screen=multi-touch',
          `hw.lcd.width=${GALAXY_TAB_S7_PLUS.displayWidth}`,
          `hw.lcd.height=${GALAXY_TAB_S7_PLUS.displayHeight}`,
          `hw.lcd.density=${GALAXY_TAB_S7_PLUS.dpi}`,
          'hw.keyboard=yes',
          'hw.mainKeys=no',
          'hw.dPad=no',
          'hw.gpu.enabled=yes',
          'hw.gpu.mode=swiftshader_indirect',
          'image.sysdir.1=system-images/android-33/default/x86_64/',
          'tag.display=Default Android System Image',
          'tag.id=default',
          'disk.dataPartition.size=2048M',
          '',
        ].join('\n'),
        'utf8'
      );
    }

    const quickBootSnapshotDir = path.join(avdDir, 'snapshots', 'default_boot');
    return {
      avdName: AVD_NAME,
      sdkRoot,
      avdHome,
      emulatorBin,
      sysImgDir,
      grpcPort: DEFAULT_GRPC_PORT,
      consolePort: DEFAULT_CONSOLE_PORT,
      ramMb: 2048,
      cpuCores: 4,
      displayWidth: GALAXY_TAB_S7_PLUS.displayWidth,
      displayHeight: GALAXY_TAB_S7_PLUS.displayHeight,
      dpi: GALAXY_TAB_S7_PLUS.dpi,
      useQuickBootSnapshot: fs.existsSync(quickBootSnapshotDir),
    };
  }

  /**
   * Probes whether a live Android Emulator gRPC endpoint is already running on localhost
   * (e.g., across hot dev-server reloads) and attaches cleanly instead of launching a second VM.
   */
  async checkAndSyncLiveVm(): Promise<VmRuntimeState> {
    if (!webrtcBridge.connectGrpc(DEFAULT_GRPC_PORT)) {
      return this.getState();
    }

    const status = await webrtcBridge.getStatus(1500);
    if (!status) {
      if (!this.childProc) {
        this.state.running = false;
        this.state.booted = false;
      }
      return this.getState();
    }

    this.state.running = true;
    this.state.attachedExternal = !this.childProc;
    this.state.uptimeMs = status.uptimeMs;
    this.state.heartbeat = status.heartbeat;

    let adbBooted = false;
    const adbBin = resolveAdbBinaryPath();
    if (adbBin) {
      try {
        const { stdout } = await execFileAsync(
          adbBin,
          ['-s', this.state.adbSerial, 'shell', 'getprop', 'sys.boot_completed'],
          { timeout: 2000 }
        );
        adbBooted = stdout.trim() === '1';
      } catch {
        adbBooted = false;
      }
    }

    const fullyBooted = Boolean(status.booted && adbBooted);
    this.state.booted = fullyBooted;
    if (fullyBooted) {
      this.state.booting = false;
      if (!this.state.bootCompletedAt) {
        this.state.bootCompletedAt = Date.now();
      }
    }
    return this.getState();
  }

  /**
   * Orchestrates full automatic non-KVM provisioning -> AVD creation -> Emulator TCG boot
   * -> real sys.boot_completed=1 verification -> WebRTC video pipeline activation.
   */
  async ensureBootedAndStreaming(forceRetry = false): Promise<boolean> {
    if (this.bootPromise && !forceRetry) {
      return this.bootPromise;
    }

    const run = async (): Promise<boolean> => {
      this.bootCancelled = false;

      // 1. Check if VM is already running and booted on gRPC 8554
      const existing = await this.checkAndSyncLiveVm();
      if (existing.running && existing.booted) {
        provisioningService.setStage('Starting Video Stream', 'Attaching VP8 WebRTC capture to running Android 13 VM.');
        await webrtcBridge.ensureMediaPipeline();
        provisioningService.setStage('Ready', 'Samsung Galaxy Tab S7+ (Android 13) booted and ready for streaming.', {
          percent: 100,
        });
        return true;
      }

      // 2. Provision Android 13 image and official emulator runtime (reuses disk cache when valid)
      const provResult: ProvisioningProgress = await provisioningService.ensureAssetsProvisioned(forceRetry);
      if (provResult.state === 'Failed') {
        this.state.lastError = provResult.error;
        return false;
      }

      const { sysImgDir } = provisioningService.getResolvedPaths();
      if (!sysImgDir) {
        provisioningService.setStage('Failed', 'Android 13 system image directory missing after verification.');
        return false;
      }

      // 3. Prepare Samsung Galaxy Tab S7+ AVD configuration (No-KVM)
      provisioningService.setStage(
        'Preparing Virtual Machine',
        'Configuring Samsung Galaxy Tab S7+ (2800 × 1752, 10-pt multi-touch, No-KVM TCG) AVD.'
      );
      const launchCfg = await this.prepareAvdWorkspace(sysImgDir);

      // Re-check right before spawning in case an existing VM finished booting during prep
      const recheck = await this.checkAndSyncLiveVm();
      if (!recheck.running) {
        provisioningService.setStage(
          'Installing Runtime',
          'Launching non-KVM QEMU TCG Android 13 runtime (-accel off, SwiftShader GLES)...'
        );
        const spawned = this.spawnEmulatorProcess(launchCfg);
        if (!spawned) {
          provisioningService.setStage('Failed', this.state.lastError ?? 'Failed to spawn Android 13 VM.');
          return false;
        }
      }

      // 4. Poll real boot completion (never fabricate readiness)
      this.state.booting = true;
      provisioningService.setStage(
        'Booting Android',
        'Android 13 VM started in non-KVM TCG mode; awaiting sys.boot_completed=1...'
      );
      this.emitLog('INFO', 'runtime', 'Android 13 VM launched in software TCG mode; polling sys.boot_completed=1.');

      const maxWaitMs = 1_200_000; // Software TCG cold-boot budget (20 min under nested/sandbox virtualization)
      const started = Date.now();
      while (!this.bootCancelled && Date.now() - started < maxWaitMs) {
        await new Promise((r) => setTimeout(r, 4000));
        if (this.bootCancelled) break;

        if (!this.state.running && !this.state.attachedExternal) {
          const errMsg = this.state.lastError ?? 'Android Emulator process exited unexpectedly during boot.';
          provisioningService.setStage('Failed', errMsg);
          this.state.booting = false;
          return false;
        }

        const synced = await this.checkAndSyncLiveVm();
        const elapsedSec = Math.round((Date.now() - started) / 1000);
        if (synced.booted) {
          provisioningService.setStage(
            'Starting Video Stream',
            `Android 13 sys.boot_completed=1 verified in ${elapsedSec}s; initializing WebRTC VP8 stream...`
          );
          await webrtcBridge.ensureMediaPipeline();
          provisioningService.setStage(
            'Ready',
            `Samsung Galaxy Tab S7+ (Android 13) booted (${elapsedSec}s) with live WebRTC pipeline.`,
            { percent: 100 }
          );
          this.emitLog('INFO', 'runtime', `Android 13 VM booted cleanly (sys.boot_completed=1) in ${elapsedSec}s.`);
          return true;
        }

        provisioningService.setStage(
          'Booting Android',
          `Booting Android 13 in software TCG (${elapsedSec}s elapsed · guest heartbeat ${synced.heartbeat})...`
        );
      }

      if (!this.bootCancelled) {
        const timeoutMsg =
          'Android 13 VM has not reached sys.boot_completed=1 yet under software QEMU TCG (hardware KVM unavailable in container).';
        this.state.lastError = timeoutMsg;
        this.state.booting = false;
        provisioningService.setStage('Failed', timeoutMsg);
        this.emitLog('ERROR', 'runtime', timeoutMsg);
      }
      return false;
    };

    this.bootPromise = run().finally(() => {
      this.bootPromise = null;
    });
    return this.bootPromise;
  }

  private spawnEmulatorProcess(cfg: VmLaunchConfig): boolean {
    try {
      const args = buildEmulatorLaunchArgs(cfg);
      const env = buildEmulatorEnv(cfg);
      const child = spawn(cfg.emulatorBin, args, {
        env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      this.childProc = child;
      this.state.running = true;
      this.state.booting = true;
      this.state.booted = false;
      this.state.attachedExternal = false;
      this.state.pid = child.pid ?? null;
      this.state.startedAt = Date.now();
      this.state.lastError = null;

      const handleOutput = (data: Buffer, isErr: boolean) => {
        const lines = data.toString('utf8').split('\n').map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (line.includes('FATAL') || line.includes('ERROR')) {
            this.state.lastError = line;
            this.emitLog('ERROR', 'runtime', line);
          } else if (isErr && line.includes('WARNING')) {
            this.emitLog('WARN', 'runtime', line);
          }
        }
      };

      child.stdout?.on('data', (d: Buffer) => handleOutput(d, false));
      child.stderr?.on('data', (d: Buffer) => handleOutput(d, true));

      child.on('exit', (code, signal) => {
        const msg = `Android Emulator exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`;
        this.childProc = null;
        this.state.running = false;
        this.state.booting = false;
        this.state.booted = false;
        this.state.pid = null;
        if (code && code !== 0 && !this.bootCancelled) {
          this.state.lastError = msg;
          this.emitLog('ERROR', 'runtime', msg);
        }
        webrtcBridge.disconnectGrpc();
      });

      webrtcBridge.connectGrpc(cfg.grpcPort);
      return true;
    } catch (err) {
      this.state.lastError = err instanceof Error ? err.message : 'Spawn error';
      this.state.running = false;
      this.state.booting = false;
      return false;
    }
  }

  async stopVm(preserveExternal = true): Promise<void> {
    this.bootCancelled = true;
    await webrtcBridge.shutdownAll();

    if (this.childProc && !this.childProc.killed) {
      const proc = this.childProc;
      proc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
          resolve();
        }, 8000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } else if (!preserveExternal && this.state.running) {
      const adbBin = resolveAdbBinaryPath();
      if (adbBin) {
        await execFileAsync(adbBin, ['-s', this.state.adbSerial, 'emu', 'kill'], { timeout: 5000 }).catch(() => null);
      }
    }

    this.childProc = null;
    this.state.running = false;
    this.state.booting = false;
    this.state.booted = false;
    this.state.pid = null;
  }

  async restartVm(): Promise<boolean> {
    await this.stopVm(false);
    return this.ensureBootedAndStreaming(true);
  }
}

export const vmManager = new AndroidVmManager();
