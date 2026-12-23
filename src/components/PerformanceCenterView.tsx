import {
  Activity,
  Cpu,
  Download,
  Gauge,
  HardDrive,
  Network,
  Pause,
  Play,
  Server,
  Square,
  Video,
} from 'lucide-react';
import { formatBytes } from '../lib/guestPolicy.ts';
import { PERFORMANCE_MODE_PROFILES } from '../lib/touchEngine.ts';
import type { PerformanceMode, RecordingState, RuntimeProbeResult, SystemTelemetry } from '../lib/types.ts';
import type { NavSectionId } from './Sidebar.tsx';

interface PerformanceCenterViewProps {
  mode: 'performance-center' | 'screen-recording';
  telemetry: SystemTelemetry | null;
  probe: RuntimeProbeResult | null;
  activePerformanceMode: PerformanceMode;
  onChangePerformanceMode: (mode: PerformanceMode) => Promise<void>;
  recording: RecordingState;
  onStartRecording: (quality: RecordingState['quality']) => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  onNavigate: (nav: NavSectionId) => void;
}

export function PerformanceCenterView({
  mode,
  telemetry,
  probe,
  activePerformanceMode,
  onChangePerformanceMode,
  recording,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onNavigate,
}: PerformanceCenterViewProps) {
  const formatDuration = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  if (mode === 'screen-recording') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Screen Recording</h1>
            <p className="text-sm text-[#8B97AB] mt-1">
              Captures the live WebRTC Android video stream directly into WebM using hardware-safe MediaRecorder.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('android-stream')}
            className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] transition-colors"
          >
            Go to Android Stream
          </button>
        </div>

        <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#2F8BFF]/15 border border-[#2F8BFF]/30 flex items-center justify-center">
                <Video className="w-5 h-5 text-[#2F8BFF]" />
              </div>
              <div>
                <p className="text-base font-semibold text-[#F5F7FB]">
                  Recorder Status: <span className="capitalize">{recording.status}</span>
                </p>
                <p className="text-xs text-[#8B97AB] font-mono tabular-nums mt-0.5">
                  Duration: {formatDuration(recording.elapsedMs)} · Quality: {recording.quality}
                  {recording.sizeBytes > 0 ? ` · ${formatBytes(recording.sizeBytes)}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(recording.status === 'idle' || recording.status === 'stopped') && (
                <button
                  type="button"
                  onClick={() => onStartRecording(recording.quality)}
                  className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Start Recording</span>
                </button>
              )}
              {recording.status === 'recording' && (
                <button
                  type="button"
                  onClick={onPauseRecording}
                  className="px-4 py-2 rounded-xl border border-[#24314B] bg-[#0D1424] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause Recording</span>
                </button>
              )}
              {recording.status === 'paused' && (
                <button
                  type="button"
                  onClick={onResumeRecording}
                  className="px-4 py-2 rounded-xl bg-[#42D6A0]/20 border border-[#42D6A0]/40 text-xs font-medium text-[#42D6A0] inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume Recording</span>
                </button>
              )}
              {(recording.status === 'recording' || recording.status === 'paused') && (
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="px-4 py-2 rounded-xl bg-[#FF7B8C]/15 border border-[#FF7B8C]/40 text-xs font-medium text-[#FF7B8C] inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Recording</span>
                </button>
              )}
              {recording.blobUrl && (
                <a
                  href={recording.blobUrl}
                  download={`moon-studio-recording-${Date.now()}.webm`}
                  className="px-4 py-2 rounded-xl bg-[#42D6A0]/20 border border-[#42D6A0]/40 text-xs font-medium text-[#42D6A0] inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Recording</span>
                </a>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4 text-xs text-[#8B97AB] leading-relaxed">
            {probe?.runtimeStatus === 'available'
              ? 'Active WebRTC media track detected. Recordings encode directly from the live video track without screenshot polling.'
              : 'No active Android WebRTC video stream is currently running. Start or attach an Android 13 stream on the Android Stream page before capturing video.'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Performance Center</h1>
        <p className="text-sm text-[#8B97AB] mt-1">
          Event-driven host resource utilization, streaming pipeline configuration, and hardware capability audit.
        </p>
      </div>

      {/* Performance Mode Selector */}
      <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
            <Gauge className="w-4 h-4 text-[#2F8BFF]" />
            <span>Streaming Performance Mode</span>
          </h2>
          <span className="text-xs text-[#8B97AB]">
            Hardware Acceleration:{' '}
            <strong className={telemetry?.hardwareAcceleration ? 'text-[#42D6A0]' : 'text-[#8B97AB]'}>
              {telemetry?.hardwareAcceleration ? 'Available' : 'Unavailable (Software fallback)'}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.values(PERFORMANCE_MODE_PROFILES)).map((profile) => {
            const active = activePerformanceMode === profile.mode;
            return (
              <button
                key={profile.mode}
                type="button"
                onClick={() => onChangePerformanceMode(profile.mode)}
                className={`text-left rounded-xl border p-4 transition-colors space-y-2 ${
                  active
                    ? 'border-[#2F8BFF] bg-[#2F8BFF]/15'
                    : 'border-[#24314B] bg-[#0D1424] hover:bg-[#17243C]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#F5F7FB]">{profile.label}</span>
                  {active && <span className="text-[11px] font-medium text-[#63A5FF]">Active</span>}
                </div>
                <p className="text-xs text-[#8B97AB] leading-relaxed">{profile.description}</p>
                <p className="text-[11px] font-mono tabular-nums text-[#8B97AB] pt-1 border-t border-[#24314B]">
                  {profile.targetBitrateKbps} kbps · {profile.targetFps} fps · {Math.round(profile.resolutionScale * 100)}%
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          {
            label: 'CPU Utilization',
            value: telemetry ? `${telemetry.cpuUtilizationPct}%` : '—',
            sub: telemetry ? `${telemetry.cpuCores} cores` : '',
            icon: Cpu,
          },
          {
            label: 'RAM Utilization',
            value: telemetry ? `${telemetry.ramUtilizationPct}%` : '—',
            sub: telemetry ? `${formatBytes(telemetry.ramAvailableBytes)} available` : '',
            icon: Server,
          },
          {
            label: 'Storage Usage',
            value: telemetry ? `${telemetry.storageUtilizationPct}%` : '—',
            sub: telemetry ? `${formatBytes(telemetry.storageUsedBytes)} used` : '',
            icon: HardDrive,
          },
          {
            label: 'Streaming Bitrate',
            value: telemetry ? `${telemetry.streamingBitrateKbps} kbps` : '—',
            sub: telemetry ? `${telemetry.frameRate} fps · ${telemetry.droppedFrames} dropped` : '',
            icon: Activity,
          },
          {
            label: 'Network & Sessions',
            value: telemetry ? `${telemetry.networkThroughputKbps} kbps` : '—',
            sub: telemetry
              ? `${telemetry.averageLatencyMs} ms avg · ${telemetry.activeSessionCount} active sessions`
              : '',
            icon: Network,
          },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.label} className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#8B97AB]">
                <span>{metric.label}</span>
                <Icon className="w-4 h-4 text-[#2F8BFF]" />
              </div>
              <p className="text-xl font-semibold text-[#F5F7FB] font-mono tabular-nums">{metric.value}</p>
              <p className="text-[11px] text-[#8B97AB] font-mono tabular-nums">{metric.sub}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
