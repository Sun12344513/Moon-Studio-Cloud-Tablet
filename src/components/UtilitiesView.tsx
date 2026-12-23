import { useState } from 'react';
import {
  Activity,
  Camera,
  Clipboard,
  Cpu,
  FolderOpen,
  Gauge,
  HardDrive,
  Keyboard,
  Network,
  RotateCw,
  Sliders,
  Tablet,
  Terminal,
  Touchpad,
  UserCheck,
  Video,
} from 'lucide-react';
import { formatBytes } from '../lib/guestPolicy.ts';
import type {
  DeviceSpec,
  GuestAccount,
  GuestSession,
  RuntimeProbeResult,
  SystemLogEntry,
  SystemTelemetry,
} from '../lib/types.ts';
import type { GuestRuntimePrefs } from '../hooks/useMoonStudio.ts';
import type { NavSectionId } from './Sidebar.tsx';

interface UtilitiesViewProps {
  mode: 'utilities' | 'system-logs';
  device: DeviceSpec;
  guest: GuestAccount;
  session: GuestSession;
  probe: RuntimeProbeResult | null;
  telemetry: SystemTelemetry | null;
  prefs: GuestRuntimePrefs;
  logs: SystemLogEntry[];
  onNavigate: (nav: NavSectionId) => void;
  onSendControl: (category: string, action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onManualScreenshot: () => void;
  onRetryProbe: () => void;
}

export function UtilitiesView({
  mode,
  device,
  guest,
  session,
  probe,
  telemetry,
  prefs,
  logs,
  onNavigate,
  onSendControl,
  onManualScreenshot,
  onRetryProbe,
}: UtilitiesViewProps) {
  const [activeTool, setActiveTool] = useState<string>('clipboard');
  const [clipboardText, setClipboardText] = useState(prefs.clipboardText);
  const [keyboardText, setKeyboardText] = useState('');
  const [logFilter, setLogFilter] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL');

  const filteredLogs = logs.filter((l) => (logFilter === 'ALL' ? true : l.level === logFilter));

  if (mode === 'system-logs') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">System Logs</h1>
            <p className="text-sm text-[#8B97AB] mt-1">
              Live audit and diagnostic records for runtime probes, WebRTC signaling, touch events, and storage.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1424] border border-[#24314B]">
            {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLogFilter(lvl)}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  logFilter === lvl
                    ? 'bg-[#2F8BFF] text-[#F5F7FB]'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#24314B] bg-[#0D1424] overflow-hidden">
          {filteredLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#8B97AB]">No matching log entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#24314B] max-h-[540px] overflow-y-auto font-mono text-xs">
              {filteredLogs.map((entry) => (
                <div key={entry.id} className="px-4 py-3 flex items-start gap-3 hover:bg-[#121C30]/60">
                  <span className="text-[#8B97AB] tabular-nums shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                  <span
                    className={`w-12 shrink-0 font-semibold ${
                      entry.level === 'ERROR'
                        ? 'text-[#FF7B8C]'
                        : entry.level === 'WARN'
                        ? 'text-[#F5B971]'
                        : 'text-[#42D6A0]'
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className="text-[#63A5FF] w-16 shrink-0">[{entry.source}]</span>
                  <span className="text-[#F5F7FB] break-words">{entry.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const tools = [
    { id: 'keyboard', label: 'Virtual Keyboard', icon: Keyboard, action: () => setActiveTool('keyboard') },
    { id: 'clipboard', label: 'Clipboard Synchronization', icon: Clipboard, action: () => setActiveTool('clipboard') },
    { id: 'files', label: 'File Transfer', icon: FolderOpen, action: () => onNavigate('file-manager') },
    { id: 'screenshot', label: 'Screenshot (Manual)', icon: Camera, action: onManualScreenshot },
    { id: 'recording', label: 'Screen Recording', icon: Video, action: () => onNavigate('screen-recording') },
    { id: 'device-info', label: 'Device Information', icon: Tablet, action: () => onNavigate('my-device') },
    { id: 'logs', label: 'System Logs', icon: Terminal, action: () => onNavigate('system-logs') },
    { id: 'network', label: 'Network Diagnostics', icon: Network, action: () => setActiveTool('network') },
    { id: 'display-cal', label: 'Display Calibration', icon: Sliders, action: () => setActiveTool('display-cal') },
    { id: 'touch-cal', label: 'Touch Calibration', icon: Touchpad, action: () => onNavigate('android-stream') },
    { id: 'orientation', label: 'Orientation Control', icon: RotateCw, action: () => setActiveTool('orientation') },
    { id: 'session-info', label: 'Session Information', icon: UserCheck, action: () => onNavigate('session-management') },
    { id: 'storage', label: 'Storage Explorer', icon: HardDrive, action: () => setActiveTool('storage') },
    { id: 'perf', label: 'Performance Monitor', icon: Gauge, action: () => onNavigate('performance-center') },
    { id: 'conn-diag', label: 'Connection Diagnostics', icon: Activity, action: onRetryProbe },
    { id: 'stream-stats', label: 'Stream Statistics', icon: Cpu, action: () => setActiveTool('stream-stats') },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Cloud Tablet Utilities</h1>
        <p className="text-sm text-[#8B97AB] mt-1">
          Practical diagnostics, input tools, clipboard bridge, calibration, and hardware inspection utilities.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {tools.map((tool) => {
          const Icon = tool.icon;
          const isSelected = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={tool.action}
              className={`rounded-xl border p-4 text-left transition-colors flex items-center gap-3 ${
                isSelected
                  ? 'border-[#2F8BFF] bg-[#2F8BFF]/15 text-[#F5F7FB]'
                  : 'border-[#24314B] bg-[#121C30] hover:bg-[#192742] text-[#F5F7FB]'
              }`}
            >
              <Icon className="w-4 h-4 text-[#2F8BFF] shrink-0" />
              <span className="text-xs font-medium truncate">{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* Interactive Utility Detail Workspace */}
      <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-6 space-y-4">
        {activeTool === 'clipboard' && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Clipboard Synchronization</h2>
            <p className="text-xs text-[#8B97AB]">
              Sync text payload to your isolated guest Android clipboard buffer.
            </p>
            <textarea
              rows={3}
              value={clipboardText}
              onChange={(e) => setClipboardText(e.target.value)}
              placeholder="Paste text to synchronize with Galaxy Tab S7+ clipboard..."
              className="w-full rounded-xl border border-[#24314B] bg-[#0D1424] p-3 text-xs text-[#F5F7FB]"
            />
            <button
              type="button"
              onClick={() => onSendControl('clipboard', 'sync', { text: clipboardText })}
              className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB]"
            >
              Sync Clipboard
            </button>
          </div>
        )}

        {activeTool === 'keyboard' && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Virtual Keyboard Bridge</h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={keyboardText}
                onChange={(e) => setKeyboardText(e.target.value)}
                placeholder="Type text to inject into Android..."
                className="flex-1 rounded-xl border border-[#24314B] bg-[#0D1424] px-3.5 py-2 text-xs text-[#F5F7FB]"
              />
              <button
                type="button"
                onClick={() => {
                  onSendControl('input', 'keyboard_text', { text: keyboardText });
                  setKeyboardText('');
                }}
                className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB]"
              >
                Send Keystrokes
              </button>
            </div>
          </div>
        )}

        {activeTool === 'network' && (
          <div className="space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Network &amp; Connection Diagnostics</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3">
                <p className="text-[#8B97AB]">ADB Host Configured</p>
                <p className="text-[#F5F7FB] font-medium mt-1">
                  {probe?.remoteAdbConfigured ? 'Configured' : 'Unconfigured'}
                </p>
              </div>
              <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3">
                <p className="text-[#8B97AB]">WebRTC Producer</p>
                <p className="text-[#F5F7FB] font-medium mt-1">
                  {probe?.remoteWebRtcConfigured ? 'Configured' : 'Unconfigured'}
                </p>
              </div>
              <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3">
                <p className="text-[#8B97AB]">Host Network</p>
                <p className="text-[#42D6A0] font-medium mt-1">
                  {telemetry?.networkStatus ?? 'online'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTool === 'display-cal' && (
          <div className="space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Display Calibration</h2>
            <p className="text-[#8B97AB]">
              Native Panel: {device.displayWidth} × {device.displayHeight} · {device.dpi} DPI · Aspect {device.aspectRatioLabel}
            </p>
          </div>
        )}

        {activeTool === 'orientation' && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Orientation Control</h2>
            <div className="flex flex-wrap gap-2">
              {([0, 90, 180, 270] as const).map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => onSendControl('display', 'rotate', { rotation: deg })}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-medium ${
                    prefs.rotation === deg
                      ? 'border-[#2F8BFF] bg-[#2F8BFF]/20 text-[#F5F7FB]'
                      : 'border-[#24314B] bg-[#0D1424] text-[#8B97AB]'
                  }`}
                >
                  {deg}° {deg === 0 || deg === 180 ? '(Landscape)' : '(Portrait)'}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTool === 'storage' && (
          <div className="space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Host &amp; Guest Storage Explorer</h2>
            <p className="text-[#8B97AB] font-mono tabular-nums">
              Host Disk Used: {telemetry ? formatBytes(telemetry.storageUsedBytes) : '—'} /{' '}
              {telemetry ? formatBytes(telemetry.storageTotalBytes) : '—'} · Guest Namespace: /data/uploads/{guest.guestId}
            </p>
          </div>
        )}

        {activeTool === 'stream-stats' && (
          <div className="space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Stream Statistics</h2>
            <p className="text-[#8B97AB] font-mono tabular-nums">
              Session {session.sessionId} · Bitrate: {telemetry?.streamingBitrateKbps ?? 0} kbps · FPS:{' '}
              {telemetry?.frameRate ?? 0} · Dropped: {telemetry?.droppedFrames ?? 0}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
