import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  ExternalLink,
  HardDrive,
  MonitorPlay,
  Network,
  RefreshCw,
  Server,
  ShieldCheck,
  Tablet,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatRemainingLifetime } from '../lib/guestPolicy.ts';
import type {
  ActivityEvent,
  DeviceSpec,
  FutureOsConfig,
  GuestAccount,
  GuestSession,
  PublicAppConfig,
  RuntimeProbeResult,
  StreamStatus,
  SystemTelemetry,
} from '../lib/types.ts';
import type { NavSectionId } from './Sidebar.tsx';

interface DashboardViewProps {
  mode: 'dashboard' | 'my-device' | 'device-status';
  guest: GuestAccount;
  session: GuestSession;
  device: DeviceSpec;
  futureOsConfigs: FutureOsConfig[];
  appConfig: PublicAppConfig | null;
  probe: RuntimeProbeResult | null;
  telemetry: SystemTelemetry | null;
  streamStatus: StreamStatus;
  wsConnected: boolean;
  activities: ActivityEvent[];
  onNavigate: (nav: NavSectionId) => void;
  onRetryProbe: () => void;
  onRetryProvisioning: () => void;
  onSendControl: (category: string, action: string, payload?: Record<string, unknown>) => Promise<unknown>;
}

const VERIFIED_ARCHITECTURE_REFS = [
  {
    name: 'Genymobile / scrcpy',
    license: 'Apache-2.0',
    url: 'https://github.com/Genymobile/scrcpy',
    rationale: 'Low-latency Android display streaming and touch injection over ADB with zero KVM or root requirement.',
  },
  {
    name: 'NetrisTV / ws-scrcpy',
    license: 'Apache-2.0 / MIT',
    url: 'https://github.com/NetrisTV/ws-scrcpy',
    rationale: 'Reference Node.js + WebSocket + ADB browser client architecture for multi-touch remote Android control.',
  },
  {
    name: 'QEMU TCG Software Emulation',
    license: 'GPLv2',
    url: 'https://www.qemu.org/docs/master/devel/tcg.html',
    rationale: 'User-space dynamic binary translation (-accel tcg) that runs without hardware virtualization or kernel KVM access.',
  },
  {
    name: 'WebRTC Standard (W3C / IETF RFC 8831)',
    license: 'BSD-3-Clause',
    url: 'https://webrtc.org',
    rationale: 'Browser-native SRTP media transport and DTLS/SCTP data channels for adaptive streaming.',
  },
];

export function DashboardView({
  mode,
  guest,
  session,
  device,
  futureOsConfigs,
  appConfig,
  probe,
  telemetry,
  streamStatus,
  wsConnected,
  activities,
  onNavigate,
  onRetryProbe,
  onRetryProvisioning,
  onSendControl,
}: DashboardViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [futureOsExpanded, setFutureOsExpanded] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const lifetime = formatRemainingLifetime(guest.expiresAt, guest.createdAt, nowMs);
  const sessionElapsedMin = Math.max(0, Math.floor((nowMs - session.createdAt) / 60_000));
  const sessionHours = Math.floor(sessionElapsedMin / 60);
  const sessionMins = sessionElapsedMin % 60;
  const sessionDurationLabel = `${sessionHours}h ${sessionMins}m`;

  const runtimeOnline = probe?.runtimeStatus === 'available';
  const runtimeBooting = probe?.runtimeStatus === 'booting';
  const prov = probe?.provisioning;

  const statusRows = [
    {
      label: 'Website Online',
      active: true,
      statusText: 'Online',
      detail: 'React UI active',
    },
    {
      label: 'Backend Online',
      active: probe ? probe.serviceStatuses.backendOnline : wsConnected,
      statusText: probe?.serviceStatuses.backendOnline || wsConnected ? 'Online' : 'Offline',
      detail: wsConnected ? 'HTTP + WS live' : 'HTTP API ready',
    },
    {
      label: 'Android Image',
      active: Boolean(probe?.serviceStatuses.androidImageAvailable),
      statusText: probe?.serviceStatuses.androidImageAvailable ? 'Available' : prov?.state === 'Downloading Android Image' ? 'Downloading' : 'Missing',
      detail: probe?.serviceStatuses.androidImageAvailable ? 'API 33 verified' : prov?.percent !== null && prov?.percent !== undefined ? `${prov.percent}%` : 'Awaiting image',
    },
    {
      label: 'Android Runtime',
      active: Boolean(probe?.serviceStatuses.androidRuntimeInstalled),
      statusText: probe?.serviceStatuses.androidRuntimeInstalled ? 'Installed' : 'Missing',
      detail: probe?.qemuTcgAvailable ? 'No-KVM QEMU TCG' : 'Not installed',
    },
    {
      label: 'Android VM Booted',
      active: Boolean(probe?.serviceStatuses.androidDeviceBooted),
      statusText: probe?.serviceStatuses.androidDeviceBooted ? 'Booted' : runtimeBooting ? 'Booting' : 'Not Booted',
      detail: probe?.serviceStatuses.androidDeviceBooted
        ? 'sys.boot_completed=1'
        : runtimeBooting
        ? prov?.state ?? 'TCG Booting'
        : 'Not running',
    },
    {
      label: 'WebRTC Connected',
      active: Boolean(probe?.serviceStatuses.webrtcConnected),
      statusText: probe?.serviceStatuses.webrtcConnected ? 'Connected' : 'Disconnected',
      detail: probe?.serviceStatuses.webrtcConnected ? 'VP8 RTP live' : probe?.webrtcSignalingReady ? 'Signaling /ws' : 'Offline',
    },
    {
      label: 'Android Device Ready',
      active: Boolean(probe?.serviceStatuses.androidDeviceReady),
      statusText: probe?.serviceStatuses.androidDeviceReady ? 'Ready' : runtimeBooting ? 'Booting' : 'Unavailable',
      detail: probe?.serviceStatuses.androidDeviceReady ? 'Interactive VM' : 'Awaiting boot',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">
            {mode === 'dashboard'
              ? 'Cloud Control Center'
              : mode === 'my-device'
              ? 'My Device'
              : 'Device & Environment Diagnostics'}
          </h1>
          <p className="text-sm text-[#8B97AB] mt-1">
            {device.model} · Android {device.androidVersion} ·{' '}
            {appConfig?.operatingMode === 'configured_remote_node'
              ? 'Configured Remote Node'
              : 'Zero-Config Default Mode (No-KVM)'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRetryProbe}
            className="px-3.5 py-2 rounded-xl border border-[#24314B] bg-[#121C30] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#63A5FF]" />
            <span>Probe Environment</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('android-stream')}
            className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-2 transition-colors whitespace-nowrap shadow-sm"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>Open Android Stream</span>
          </button>
        </div>
      </div>

      {/* 7 Explicit Service Statuses Bar */}
      <section aria-label="Service health breakdown" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {statusRows.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#24314B] bg-[#0D1424] px-3.5 py-2.5 flex flex-col justify-between gap-1.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-[#F5F7FB] truncate">{item.label}</span>
              {item.active ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#42D6A0] shrink-0" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-[#FF7B8C] shrink-0" />
              )}
            </div>
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              <span className={item.active ? 'text-[#42D6A0] font-medium' : 'text-[#8B97AB]'}>
                {item.statusText}
              </span>
              <span className="text-[#8B97AB] truncate">{item.detail}</span>
            </div>
          </div>
        ))}
      </section>

      {/* Automatic Android Provisioning Status Bar */}
      {prov && (
        <section
          aria-label="Automatic Android OS Provisioning"
          className="rounded-xl border border-[#24314B] bg-[#0D1424] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#F5F7FB]">Android 13 Auto-Provisioner:</span>
              <span
                className={
                  prov.state === 'Ready'
                    ? 'text-[#42D6A0] font-medium'
                    : prov.state === 'Failed'
                    ? 'text-[#FF7B8C] font-medium'
                    : 'text-[#63A5FF] font-medium'
                }
              >
                {prov.state}
              </span>
              {prov.verifiedSha1 && (
                <span className="text-[11px] font-mono text-[#8B97AB]">
                  SHA-1 {prov.verifiedSha1.slice(0, 10)}…
                </span>
              )}
            </div>
            <p className="text-xs text-[#8B97AB] truncate">{prov.detail}</p>
            {prov.percent !== null && prov.state !== 'Ready' && prov.state !== 'Failed' && (
              <div className="h-1.5 w-full max-w-md rounded-full bg-[#121C30] overflow-hidden border border-[#24314B]">
                <div
                  className="h-full bg-[#2F8BFF] transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, prov.percent))}%` }}
                />
              </div>
            )}
          </div>

          {(prov.state === 'Failed' || (!runtimeOnline && !runtimeBooting)) && (
            <button
              type="button"
              onClick={onRetryProvisioning}
              className="px-3 py-1.5 rounded-xl border border-[#24314B] bg-[#121C30] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#63A5FF]" />
              <span>Retry Provisioning</span>
            </button>
          )}
        </section>
      )}

      {/* Primary Device & Status Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl border border-[#24314B] bg-[#121C30] p-6 flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#2F8BFF]/15 border border-[#2F8BFF]/30 flex items-center justify-center shrink-0">
                <Tablet className="w-6 h-6 text-[#2F8BFF]" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-[#F5F7FB]">{device.model}</h2>
                <p className="text-xs text-[#8B97AB] mt-0.5">
                  Android {device.androidVersion} (API {device.apiLevel}) · {device.aspectRatioLabel} · {device.dpi} DPI
                </p>
              </div>
            </div>

            <div className="text-right">
              <span
                className={`text-xs font-medium inline-flex items-center gap-1.5 ${
                  runtimeOnline ? 'text-[#42D6A0]' : runtimeBooting ? 'text-[#63A5FF]' : 'text-[#FF7B8C]'
                }`}
              >
                {runtimeOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>
                  {runtimeOnline
                    ? 'Android Device Booted'
                    : runtimeBooting
                    ? prov?.state ?? 'Booting Android 13...'
                    : 'Android Runtime Unavailable'}
                </span>
              </span>
              <p className="text-[11px] text-[#8B97AB] mt-0.5">
                Stream: {streamStatus} · No-KVM Policy Active
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#24314B]">
            <div>
              <p className="text-xs text-[#8B97AB]">Connection</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1">
                {wsConnected ? 'WebSocket Live' : 'Disconnected'}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8B97AB]">Session Duration</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1 font-mono tabular-nums">
                {sessionDurationLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8B97AB]">Guest Expiration</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1 font-mono tabular-nums">
                {lifetime.days}d {lifetime.hours}h left
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8B97AB]">Touch Input</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1 font-mono tabular-nums whitespace-nowrap">
                {device.multiTouchMaxPointers}-pt Multi-Touch
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#8B97AB] leading-relaxed max-w-lg">
              {probe?.diagnosticMessage ?? 'Detecting host environment and non-KVM capabilities...'}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('android-stream')}
              className="text-xs font-medium text-[#63A5FF] hover:text-[#F5F7FB] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <span>Inspect Stream</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Host & Telemetry KPI Grid */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-[#8B97AB]">
              <span>Host CPU Load</span>
              <Cpu className="w-4 h-4 text-[#2F8BFF]" />
            </div>
            <div className="mt-3">
              <p className="text-2xl font-semibold text-[#F5F7FB] font-mono tabular-nums">
                {telemetry ? `${telemetry.cpuUtilizationPct}%` : '—'}
              </p>
              <p className="text-xs text-[#8B97AB] mt-1 font-mono tabular-nums">
                {telemetry ? `${telemetry.cpuCores} cores · load ${telemetry.loadAvg1m}` : 'Loading'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-[#8B97AB]">
              <span>Memory Usage</span>
              <Server className="w-4 h-4 text-[#2F8BFF]" />
            </div>
            <div className="mt-3">
              <p className="text-2xl font-semibold text-[#F5F7FB] font-mono tabular-nums">
                {telemetry ? `${telemetry.ramUtilizationPct}%` : '—'}
              </p>
              <p className="text-xs text-[#8B97AB] mt-1 font-mono tabular-nums">
                {telemetry
                  ? `${formatBytes(telemetry.ramUsedBytes)} / ${formatBytes(telemetry.ramTotalBytes)}`
                  : 'Loading'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-[#8B97AB]">
              <span>Host Storage</span>
              <HardDrive className="w-4 h-4 text-[#2F8BFF]" />
            </div>
            <div className="mt-3">
              <p className="text-2xl font-semibold text-[#F5F7FB] font-mono tabular-nums">
                {telemetry ? `${telemetry.storageUtilizationPct}%` : '—'}
              </p>
              <p className="text-xs text-[#8B97AB] mt-1 font-mono tabular-nums">
                {telemetry
                  ? `${formatBytes(telemetry.storageUsedBytes)} / ${formatBytes(telemetry.storageTotalBytes)}`
                  : 'Loading'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-[#8B97AB]">
              <span>Network Status</span>
              <Network className="w-4 h-4 text-[#42D6A0]" />
            </div>
            <div className="mt-3">
              <p className="text-2xl font-semibold text-[#F5F7FB]">
                {telemetry?.networkStatus === 'online' ? 'Online' : 'Offline'}
              </p>
              <p className="text-xs text-[#8B97AB] mt-1 font-mono tabular-nums">
                {telemetry ? `${telemetry.streamingBitrateKbps} kbps · ${telemetry.frameRate} fps` : '—'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Environment Detection & Container Restrictions */}
      {probe && (
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F5F7FB]">
                Automatic Environment Detection &amp; Default Mode
              </h2>
              <p className="text-xs text-[#8B97AB] mt-0.5">
                Zero-configuration runtime probe — operates strictly without KVM or privileged container dependencies.
              </p>
            </div>
            <span className="text-xs font-medium text-[#42D6A0]">No-KVM Policy Enforced</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3.5 space-y-1">
              <p className="text-[#8B97AB]">Operating System</p>
              <p className="font-mono text-[#F5F7FB] truncate">{probe.environment.operatingSystem}</p>
              <p className="text-[11px] text-[#8B97AB]">{probe.environment.architecture} · {probe.environment.timezone}</p>
            </div>
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3.5 space-y-1">
              <p className="text-[#8B97AB]">Container Environment</p>
              <p className="font-medium text-[#F5F7FB] truncate">{probe.environment.containerRuntimeHint}</p>
              <p className="text-[11px] text-[#8B97AB]">Privileged access: {probe.environment.privilegedAccess ? 'Yes' : 'No (Unprivileged)'}</p>
            </div>
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3.5 space-y-1">
              <p className="text-[#8B97AB]">Network &amp; Port</p>
              <p className="font-mono text-[#F5F7FB] tabular-nums">
                Port {probe.environment.activePort} · {probe.environment.networkInterfaces.length} interfaces
              </p>
              <p className="text-[11px] text-[#8B97AB] truncate">
                {Array.from(new Set(probe.environment.networkInterfaces.map((n) => n.name))).join(', ') || 'lo'}
              </p>
            </div>
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3.5 space-y-1">
              <p className="text-[#8B97AB]">Non-KVM Runtimes</p>
              <p className="text-[#F5F7FB] font-medium">
                ADB: {probe.adbAvailable ? 'Ready' : 'Absent'} · QEMU TCG: {probe.qemuTcgAvailable ? 'Ready' : 'Absent'}
              </p>
              <p className="text-[11px] text-[#8B97AB]">
                Signaling: {probe.webrtcSignalingReady ? 'Internal /ws' : 'Off'} · Touch:{' '}
                {probe.touchControllerReady ? '10-pt Ready' : 'Off'}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Quick Device Controls & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Quick Device Controls</h2>
            <button
              type="button"
              onClick={() => onNavigate('device-controls')}
              className="text-xs text-[#63A5FF] hover:text-[#F5F7FB] transition-colors"
            >
              All Controls
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {[
              { label: 'Power On', cat: 'power', act: 'power_on' },
              { label: 'Wake Screen', cat: 'power', act: 'wake' },
              { label: 'Lock Screen', cat: 'power', act: 'lock' },
              { label: 'Home', cat: 'navigation', act: 'home' },
              { label: 'Back', cat: 'navigation', act: 'back' },
              { label: 'Recent Apps', cat: 'navigation', act: 'recent_apps' },
            ].map((btn) => (
              <button
                key={btn.act}
                type="button"
                onClick={() => onSendControl(btn.cat, btn.act)}
                className="py-2 px-3 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-[#24314B] flex items-center justify-between text-xs text-[#8B97AB]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#42D6A0]" />
              Guest isolation enforced
            </span>
            <button
              type="button"
              onClick={() => onNavigate('guest-profile')}
              className="text-[#63A5FF] hover:underline inline-flex items-center gap-1"
            >
              <Clock className="w-3 h-3" />
              <span>View 30-day timer</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2F8BFF]" />
              <span>Recent Activity</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('system-logs')}
              className="text-xs text-[#63A5FF] hover:text-[#F5F7FB] transition-colors"
            >
              System Logs
            </button>
          </div>

          {activities.length === 0 ? (
            <p className="text-xs text-[#8B97AB] py-6 text-center">
              No device or file activity recorded in this guest session yet.
            </p>
          ) : (
            <div className="divide-y divide-[#24314B] max-h-60 overflow-y-auto pr-1">
              {activities.slice(0, 8).map((act) => (
                <div key={act.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#F5F7FB]">{act.action}</p>
                    <p className="text-[#8B97AB] truncate mt-0.5">{act.detail}</p>
                  </div>
                  <span className="font-mono tabular-nums text-[#8B97AB] shrink-0">
                    {new Date(act.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Verified Non-KVM Technical References (shown on Device Status) */}
      {mode === 'device-status' && (
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F5F7FB]">
              Verified Non-KVM Architecture References
            </h2>
            <p className="text-xs text-[#8B97AB] mt-0.5">
              Compatible open-source runtimes and protocols selected without KVM or privileged host dependencies.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {VERIFIED_ARCHITECTURE_REFS.map((refItem) => (
              <a
                key={refItem.name}
                href={refItem.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-[#24314B] bg-[#0D1424] hover:border-[#2F8BFF]/50 p-4 space-y-1.5 transition-colors block"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F5F7FB]">{refItem.name}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#63A5FF]">
                    <span>{refItem.license}</span>
                    <ExternalLink className="w-3 h-3" />
                  </span>
                </div>
                <p className="text-xs text-[#8B97AB] leading-relaxed">{refItem.rationale}</p>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Expandable, Visually Hidden Future OS Selection Section */}
      <div className="rounded-2xl border border-[#24314B] bg-[#0D1424] overflow-hidden">
        <button
          type="button"
          aria-expanded={futureOsExpanded}
          onClick={() => setFutureOsExpanded((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#121C30]/60 transition-colors"
        >
          <div>
            <h2 className="text-sm font-semibold text-[#F5F7FB]">
              Operating System Configurations
            </h2>
            <p className="text-xs text-[#8B97AB] mt-0.5">
              Active: Samsung Galaxy Tab S7+ — Android 13 (Expand to inspect upcoming OS targets)
            </p>
          </div>
          {futureOsExpanded ? (
            <ChevronUp className="w-4 h-4 text-[#8B97AB] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#8B97AB] shrink-0" />
          )}
        </button>

        {futureOsExpanded && (
          <div className="px-5 pb-5 pt-2 border-t border-[#24314B] space-y-3">
            <div className="rounded-xl border border-[#2F8BFF]/40 bg-[#121C30] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[#F5F7FB]">
                  {device.model} — Android {device.androidVersion}
                </p>
                <p className="text-xs text-[#8B97AB] mt-0.5">{device.notes}</p>
              </div>
              <span className="text-xs font-medium text-[#42D6A0]">Available · Active</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {futureOsConfigs.map((cfg) => (
                <div
                  key={cfg.id}
                  className="rounded-xl border border-[#24314B] bg-[#070B14]/70 p-4 opacity-75 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#F5F7FB]">{cfg.name}</p>
                    <span className="text-[11px] font-medium text-[#8B97AB]">
                      {cfg.status === 'coming_soon' ? 'Coming Soon' : 'Unavailable'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8B97AB]">
                    {cfg.deviceProfile} · {cfg.version}
                  </p>
                  <p className="text-[11px] text-[#8B97AB]/80">{cfg.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
