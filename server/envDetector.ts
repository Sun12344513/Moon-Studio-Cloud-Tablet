import fs from 'node:fs';
import os from 'node:os';
import type { EnvironmentDiagnostics, NetworkInterfaceSummary } from '../src/lib/types.ts';
import { appConfig } from './config.ts';

/**
 * Automatically detects host CPU, RAM, storage, network interfaces, OS,
 * container restrictions, and non-KVM execution compatibility.
 * Strictly prohibits accessing hardware virtualization devices or requiring privileged access.
 */
export function detectEnvironment(capabilities: {
  adbAvailable: boolean;
  qemuTcgAvailable: boolean;
  remoteAdbConfigured: boolean;
  remoteWebRtcConfigured: boolean;
}): EnvironmentDiagnostics {
  const cpus = os.cpus();
  const cpuCores = cpus.length || 1;
  const cpuModel = cpus[0]?.model?.trim() || 'Virtual CPU';
  const ramTotalBytes = os.totalmem();
  const ramAvailableBytes = os.freemem();

  let storageTotalBytes = 0;
  let storageAvailableBytes = 0;
  try {
    const stats = fs.statfsSync(process.cwd());
    storageTotalBytes = Number(stats.blocks) * Number(stats.bsize);
    storageAvailableBytes = Number(stats.bavail) * Number(stats.bsize);
  } catch {
    storageTotalBytes = 0;
    storageAvailableBytes = 0;
  }

  const networkInterfaces: NetworkInterfaceSummary[] = [];
  try {
    const nets = os.networkInterfaces();
    for (const [name, entries] of Object.entries(nets)) {
      if (!entries) continue;
      for (const entry of entries) {
        networkInterfaces.push({
          name,
          family: String(entry.family),
          internal: Boolean(entry.internal),
        });
      }
    }
  } catch {
    // Ignore restricted interface enumeration
  }

  let containerRuntimeHint = 'Standard Linux Host';
  let containerRestricted = false;
  try {
    const releaseLower = os.release().toLowerCase();
    let procVersion = '';
    if (fs.existsSync('/proc/version')) {
      procVersion = fs.readFileSync('/proc/version', 'utf8').toLowerCase();
    }
    const isDocker = fs.existsSync('/.dockerenv');
    if (releaseLower.includes('gvisor') || procVersion.includes('gvisor')) {
      containerRestricted = true;
      containerRuntimeHint = 'gVisor Sandbox Container (Unprivileged)';
    } else if (isDocker) {
      containerRestricted = true;
      containerRuntimeHint = 'Docker Container (Unprivileged Mode)';
    }
  } catch {
    containerRestricted = true;
    containerRuntimeHint = 'Restricted Runtime Container';
  }

  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  const privilegedAccess = false; // App never requests or relies on privileged mode

  let recommendedArchitecture: EnvironmentDiagnostics['recommendedArchitecture'] =
    'default_diagnostic_mode';
  if (capabilities.adbAvailable && capabilities.remoteAdbConfigured) {
    recommendedArchitecture = 'remote_adb_webrtc';
  } else if (capabilities.qemuTcgAvailable) {
    recommendedArchitecture = 'qemu_tcg_software';
  } else if (capabilities.remoteWebRtcConfigured) {
    recommendedArchitecture = 'remote_adb_webrtc';
  }

  return {
    detectedAt: Date.now(),
    operatingSystem: `${os.type()} ${os.release()}`,
    platform: os.platform(),
    kernelRelease: os.release(),
    architecture: os.arch(),
    timezone: appConfig.appTimezone,
    cpuModel,
    cpuCores,
    ramTotalBytes,
    ramAvailableBytes,
    storageTotalBytes,
    storageAvailableBytes,
    networkInterfaces,
    activePort: appConfig.appPort,
    containerRestricted: containerRestricted || uid !== 0,
    containerRuntimeHint,
    privilegedAccess,
    noKvmPolicyEnforced: true,
    hardwareAccelerationAvailable: false,
    recommendedArchitecture,
  };
}
