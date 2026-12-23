import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowLeft,
  Camera,
  Download,
  Hand,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Square,
  Vibrate,
  Video,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  computeAspectFittedRect,
  mapClientPointToAndroid,
  TouchPointerTracker,
} from '../lib/touchEngine.ts';
import type {
  DeviceSpec,
  InputMode,
  RecordingState,
  RuntimeProbeResult,
  ScalingMode,
  ScreenShakeConfig,
  StreamStatus,
} from '../lib/types.ts';
import type { GuestRuntimePrefs } from '../hooks/useMoonStudio.ts';

interface PointerVisual {
  pointerId: number;
  xPct: number;
  yPct: number;
  androidX: number;
  androidY: number;
}

interface AndroidStreamViewProps {
  device: DeviceSpec;
  probe: RuntimeProbeResult | null;
  streamStatus: StreamStatus;
  wsConnected: boolean;
  prefs: GuestRuntimePrefs;
  scalingMode: ScalingMode;
  onChangeScalingMode: (mode: ScalingMode) => void;
  inputMode: InputMode;
  onChangeInputMode: (mode: InputMode) => void;
  showTouchReticle: boolean;
  inputPaused: boolean;
  activePointersCount: number;
  shakeConfig: ScreenShakeConfig;
  onStartShake: (intensityPx: number, durationMs: number) => void;
  onStopShake: () => void;
  onResetShake: () => void;
  recording: RecordingState;
  onStartRecording: (quality: RecordingState['quality']) => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  trackerRef: RefObject<TouchPointerTracker>;
  wsRef: RefObject<WebSocket | null>;
  onCancelAllTouches: () => void;
  onReleaseAllPointers: () => void;
  onResetTouchController: () => void;
  onStopInput: () => void;
  onResumeInput: () => void;
  onReconnect: () => void;
  onRetryProbe: () => void;
  onRetryProvisioning: () => void;
  onReturnDashboard: () => void;
  onSendControl: (category: string, action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onManualScreenshot: () => void;
  immersive: boolean;
  onToggleImmersive: (next: boolean) => void;
}

export function AndroidStreamView({
  device,
  probe,
  streamStatus,
  wsConnected,
  prefs,
  scalingMode,
  onChangeScalingMode,
  inputMode,
  onChangeInputMode,
  showTouchReticle,
  inputPaused,
  activePointersCount,
  shakeConfig,
  onStartShake,
  onStopShake,
  onResetShake,
  recording,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  videoRef,
  trackerRef,
  wsRef,
  onCancelAllTouches,
  onReleaseAllPointers,
  onResetTouchController,
  onStopInput,
  onResumeInput,
  onReconnect,
  onRetryProbe,
  onRetryProvisioning,
  onReturnDashboard,
  onSendControl,
  onManualScreenshot,
  immersive,
  onToggleImmersive,
}: AndroidStreamViewProps) {
  const viewportStageRef = useRef<HTMLDivElement | null>(null);
  const touchSurfaceRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 960, height: 600 });
  const [visualPointers, setVisualPointers] = useState<PointerVisual[]>([]);
  const [lastTouchCoord, setLastTouchCoord] = useState<{ x: number; y: number; gesture?: string } | null>(null);
  const [diagnosticDismissed, setDiagnosticDismissed] = useState(false);

  const [shakeIntensityInput, setShakeIntensityInput] = useState(shakeConfig.intensityPx);
  const [shakeDurationInput, setShakeDurationInput] = useState(shakeConfig.durationMs);
  const [recordingQuality, setRecordingQuality] = useState<RecordingState['quality']>(recording.quality);
  const [showEmergencyPanel, setShowEmergencyPanel] = useState(false);

  const isPortrait = prefs.rotation === 90 || prefs.rotation === 270;
  const effectiveDeviceWidth = isPortrait ? device.displayHeight : device.displayWidth;
  const effectiveDeviceHeight = isPortrait ? device.displayWidth : device.displayHeight;

  useEffect(() => {
    const el = viewportStageRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setStageSize({ width: Math.max(280, width - 24), height: Math.max(220, height - 24) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [immersive]);

  const fitted = useMemo(
    () =>
      computeAspectFittedRect(
        stageSize.width,
        stageSize.height,
        effectiveDeviceWidth,
        effectiveDeviceHeight,
        scalingMode
      ),
    [stageSize, effectiveDeviceWidth, effectiveDeviceHeight, scalingMode]
  );

  const syncVisualPointers = () => {
    const active = trackerRef.current.getActivePointers();
    setVisualPointers(
      active.map((p) => ({
        pointerId: p.pointerId,
        xPct: p.normalizedX * 100,
        yPct: p.normalizedY * 100,
        androidX: p.androidX,
        androidY: p.androidY,
      }))
    );
  };

  const dispatchPointerEvent = (
    kind: 'down' | 'move' | 'up' | 'cancel',
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
    const surface = touchSurfaceRef.current;
    if (!surface) return;

    const rect = surface.getBoundingClientRect();
    const mapped = mapClientPointToAndroid(
      e.clientX,
      e.clientY,
      { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      effectiveDeviceWidth,
      effectiveDeviceHeight
    );

    let payload = null;
    if (kind === 'down') {
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
      payload = trackerRef.current.pointerDown(e.pointerId, e.pointerType, mapped);
    } else if (kind === 'move') {
      payload = trackerRef.current.pointerMove(e.pointerId, mapped);
    } else {
      payload = trackerRef.current.pointerUp(e.pointerId, mapped, kind === 'cancel');
    }

    syncVisualPointers();

    if (payload) {
      setLastTouchCoord({ x: payload.x, y: payload.y, gesture: payload.gesture });
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'touch:pointer', event: payload }));
      }
    }
  };

  const isStreamingActive =
    probe?.runtimeStatus === 'available' &&
    (streamStatus === 'streaming' || Boolean(probe?.serviceStatuses.streamingConnected));

  const formatDuration = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleToggleFullscreen = async (next: boolean) => {
    onToggleImmersive(next);
    try {
      if (next && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Immersive CSS mode still works even if iframe denies native fullscreen API
    }
  };

  return (
    <div
      className={
        immersive
          ? 'fixed inset-0 z-40 bg-[#070B14] flex flex-col p-3 sm:p-4 gap-3'
          : 'flex flex-col gap-5'
      }
    >
      {/* Top Stream Control Bar */}
      <div className="rounded-2xl border border-[#24314B] bg-[#0D1424] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            {isStreamingActive ? (
              <Wifi className="w-4 h-4 text-[#42D6A0]" />
            ) : (
              <WifiOff className="w-4 h-4 text-[#FF7B8C]" />
            )}
            <span className="text-sm font-medium text-[#F5F7FB]">
              {device.model} · Android {device.androidVersion}
            </span>
          </div>
          <span aria-hidden="true" className="text-[#24314B]">|</span>
          <span className="text-xs font-mono tabular-nums text-[#8B97AB]">
            {effectiveDeviceWidth} × {effectiveDeviceHeight} · {isPortrait ? 'Portrait' : 'Landscape'}
          </span>
          <span aria-hidden="true" className="text-[#24314B]">|</span>
          <span className="text-xs text-[#8B97AB]">
            Signaling: <strong className="text-[#F5F7FB] font-medium">{wsConnected ? 'Connected' : 'Disconnected'}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Resolution / Scaling Selector */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#070B14] border border-[#24314B]">
            {(
              [
                { id: 'fit', label: 'Fit to Screen' },
                { id: 'original', label: 'Original Resolution' },
                { id: 'adaptive', label: 'Adaptive Resolution' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeScalingMode(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  scalingMode === opt.id
                    ? 'bg-[#2F8BFF] text-[#F5F7FB]'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowEmergencyPanel((v) => !v)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              inputPaused || activePointersCount > 0
                ? 'border-[#FF7B8C]/50 bg-[#FF7B8C]/15 text-[#FF7B8C]'
                : 'border-[#24314B] bg-[#121C30] hover:bg-[#1A2844] text-[#F5F7FB]'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Emergency Touch Controls</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleFullscreen(!immersive)}
            className="px-3.5 py-1.5 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-sm"
          >
            {immersive ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{immersive ? 'Exit Immersive Mode' : 'Enter Immersive Mode'}</span>
          </button>
        </div>
      </div>

      {/* Main Viewport Stage */}
      <div
        ref={viewportStageRef}
        className={`relative rounded-2xl border border-[#24314B] bg-[#070B14] flex items-center justify-center overflow-auto ${
          immersive ? 'flex-1 min-h-0' : 'min-h-[540px] p-3'
        }`}
      >
        {/* Floating Emergency Touch Control Strip */}
        {(showEmergencyPanel || immersive) && (
          <div
            role="region"
            aria-label="Emergency touch controls"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-2xl border border-[#24314B] bg-[#0D1424]/95 backdrop-blur-md shadow-2xl shadow-black/60 max-w-[95%]"
          >
            <button
              type="button"
              onClick={onCancelAllTouches}
              className="px-2.5 py-1.5 rounded-lg bg-[#FF7B8C]/15 hover:bg-[#FF7B8C]/25 border border-[#FF7B8C]/40 text-[#FF7B8C] text-xs font-medium whitespace-nowrap transition-colors"
            >
              Cancel All Touches
            </button>
            <button
              type="button"
              onClick={onReleaseAllPointers}
              className="px-2.5 py-1.5 rounded-lg bg-[#121C30] hover:bg-[#1B2A47] border border-[#24314B] text-[#F5F7FB] text-xs font-medium whitespace-nowrap transition-colors"
            >
              Release All Pointers
            </button>
            <button
              type="button"
              onClick={onResetTouchController}
              className="px-2.5 py-1.5 rounded-lg bg-[#121C30] hover:bg-[#1B2A47] border border-[#24314B] text-[#F5F7FB] text-xs font-medium whitespace-nowrap transition-colors"
            >
              Reset Touch Controller
            </button>
            {!inputPaused ? (
              <button
                type="button"
                onClick={onStopInput}
                className="px-2.5 py-1.5 rounded-lg bg-[#121C30] hover:bg-[#1B2A47] border border-[#24314B] text-[#F5B971] text-xs font-medium whitespace-nowrap transition-colors"
              >
                Stop Input
              </button>
            ) : (
              <button
                type="button"
                onClick={onResumeInput}
                className="px-2.5 py-1.5 rounded-lg bg-[#42D6A0]/15 hover:bg-[#42D6A0]/25 border border-[#42D6A0]/40 text-[#42D6A0] text-xs font-medium whitespace-nowrap transition-colors"
              >
                Resume Input
              </button>
            )}
          </div>
        )}

        {/* Galaxy Tab S7+ Hardware Container + Optional Screen Shake */}
        <div
          data-testid="android-tablet-container"
          style={
            {
              width: scalingMode === 'original' ? `${fitted.width + 24}px` : `${fitted.width}px`,
              height: scalingMode === 'original' ? `${fitted.height + 24}px` : `${fitted.height}px`,
              '--shake-px': `${shakeConfig.intensityPx}px`,
              '--shake-deg': `${Math.min(2.5, shakeConfig.intensityPx * 0.12)}deg`,
            } as React.CSSProperties
          }
          className={`relative rounded-[22px] border-[3px] border-[#24314B] bg-[#0B101B] p-2.5 shadow-2xl shadow-black/70 transition-shadow ${
            shakeConfig.enabled ? 'animate-screen-shake' : ''
          }`}
        >
          {/* Interactive Android Display Surface */}
          <div
            ref={touchSurfaceRef}
            data-testid="android-touch-surface"
            onPointerDown={(e) => dispatchPointerEvent('down', e)}
            onPointerMove={(e) => dispatchPointerEvent('move', e)}
            onPointerUp={(e) => dispatchPointerEvent('up', e)}
            onPointerCancel={(e) => dispatchPointerEvent('cancel', e)}
            onPointerLeave={(e) => {
              if (e.buttons === 0) dispatchPointerEvent('up', e);
            }}
            style={{ touchAction: 'none' }}
            className="relative w-full h-full rounded-[14px] overflow-hidden bg-[#05080F] border border-[#1B2740] select-none cursor-crosshair"
          >
            {/* Real WebRTC Video Element */}
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className="w-full h-full object-contain bg-black"
            />

            {/* Brightness Dimmer Overlay */}
            {prefs.brightness < 100 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-black"
                style={{ opacity: Math.max(0, (100 - prefs.brightness) / 140) }}
              />
            )}

            {/* Active Multi-Touch Coordinate Reticles */}
            {showTouchReticle &&
              visualPointers.map((ptr) => (
                <div
                  key={ptr.pointerId}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20"
                  style={{ left: `${ptr.xPct}%`, top: `${ptr.yPct}%` }}
                >
                  <div className="w-8 h-8 rounded-full border-2 border-[#2F8BFF] bg-[#2F8BFF]/20 flex items-center justify-center">
                    <div className="w-1.5 h-1.5 rounded-full bg-[#F5F7FB]" />
                  </div>
                  <span className="mt-1 block text-[10px] font-mono tabular-nums text-[#F5F7FB] bg-[#070B14]/90 px-1.5 py-0.5 rounded border border-[#24314B] whitespace-nowrap">
                    #{ptr.pointerId} ({ptr.androidX}, {ptr.androidY})
                  </span>
                </div>
              ))}

            {/* Honest Runtime / WebRTC Diagnostic State (shown when no live Android stream is active) */}
            {!isStreamingActive && !diagnosticDismissed && (
              <div className="absolute inset-0 z-10 flex items-start sm:items-center justify-center p-2.5 sm:p-4 bg-[#070B14]/92 backdrop-blur-sm overflow-y-auto">
                <div className="my-auto max-w-xl w-full rounded-2xl border border-[#24314B] bg-[#121C30] p-3.5 sm:p-4 space-y-2.5 shadow-2xl">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#FF7B8C]/15 border border-[#FF7B8C]/35 flex items-center justify-center shrink-0">
                        <AlertOctagon className="w-4 h-4 text-[#FF7B8C]" />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-[#F5F7FB]">
                          {probe?.errorCode === 'WEBRTC_CONNECTION_FAILURE' || streamStatus === 'webrtc_failed'
                            ? 'WebRTC Connection Failure'
                            : probe?.runtimeStatus === 'booting'
                            ? probe?.provisioning?.state ?? 'Booting Android 13'
                            : 'Android Runtime Unavailable'}
                        </h2>
                        <p className="text-xs text-[#8B97AB]">
                          {device.model} · Android {device.androidVersion} · Status: {streamStatus}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDiagnosticDismissed(true)}
                      className="text-xs text-[#8B97AB] hover:text-[#F5F7FB] transition-colors whitespace-nowrap"
                    >
                      Inspect Touch Canvas
                    </button>
                  </div>

                  <p className="text-xs sm:text-[13px] text-[#8B97AB] leading-snug">
                    {probe?.diagnosticMessage ??
                      'Checking host virtualization, ADB bridge, and WebRTC video producer availability.'}
                  </p>

                  {probe && (
                    <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-3 space-y-2 text-xs">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">Host Kernel</span>
                          <span className="font-mono text-[#F5F7FB] truncate">{probe.environment.kernelRelease}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">No-KVM Policy</span>
                          <span className="text-[#42D6A0]">Enforced</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">WebRTC Signaling</span>
                          <span className={probe.webrtcSignalingReady ? 'text-[#42D6A0]' : 'text-[#FF7B8C]'}>
                            {probe.webrtcSignalingReady
                              ? probe.remoteWebRtcConfigured
                                ? 'External Ready'
                                : 'Internal (/ws) Ready'
                              : 'Unavailable'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">Touch Controller</span>
                          <span className={probe.touchControllerReady ? 'text-[#42D6A0]' : 'text-[#FF7B8C]'}>
                            {probe.touchControllerReady ? '10-pt Ready' : 'Unavailable'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">ADB Bridge</span>
                          <span className={probe.adbAvailable ? 'text-[#42D6A0]' : 'text-[#8B97AB]'}>
                            {probe.adbAvailable
                              ? probe.adbDaemonRunning
                                ? 'Daemon Running'
                                : 'Installed'
                              : 'Not Installed'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">QEMU TCG</span>
                          <span className={probe.qemuTcgAvailable ? 'text-[#42D6A0]' : 'text-[#8B97AB]'}>
                            {probe.qemuTcgAvailable ? 'Available' : 'Not Installed'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">Android Image</span>
                          <span className={probe.androidImagePrepared ? 'text-[#42D6A0]' : 'text-[#FF7B8C]'}>
                            {probe.androidImagePrepared ? 'Prepared' : 'Not Present'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#8B97AB]">Android Booted</span>
                          <span className={probe.serviceStatuses.androidDeviceBooted ? 'text-[#42D6A0]' : 'text-[#FF7B8C]'}>
                            {probe.serviceStatuses.androidDeviceBooted ? 'Booted' : probe.runtimeStatus === 'booting' ? 'Booting' : 'Not Booted'}
                          </span>
                        </div>
                      </div>

                      {probe.requiredInfrastructure.length > 0 && (
                        <div className="pt-2 border-t border-[#24314B]">
                          <p className="text-[#F5F7FB] font-medium mb-1">Host Requirements for Live Android 13 Boot:</p>
                          <ul className="space-y-1 text-[#8B97AB] list-disc list-inside">
                            {probe.requiredInfrastructure.map((reqItem) => (
                              <li key={reqItem}>{reqItem}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onReconnect}
                      className="px-4 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Reconnect</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRetryProbe}
                      className="px-4 py-2 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#16233B] text-[#F5F7FB] text-xs font-medium transition-colors"
                    >
                      Retry
                    </button>
                    {(probe?.provisioning?.state === 'Failed' || probe?.runtimeStatus === 'unavailable') && (
                      <button
                        type="button"
                        onClick={onRetryProvisioning}
                        className="px-4 py-2 rounded-xl border border-[#2F8BFF]/40 bg-[#2F8BFF]/15 hover:bg-[#2F8BFF]/25 text-[#63A5FF] text-xs font-medium transition-colors"
                      >
                        Retry Provisioning
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDiagnosticDismissed(true)}
                      className="px-4 py-2 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#16233B] text-[#8B97AB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={onReturnDashboard}
                      className="px-4 py-2 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#16233B] text-[#8B97AB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors ml-auto"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Return to Dashboard</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Corner Telemetry Overlay when diagnostic is dismissed to inspect touch mapping */}
            {diagnosticDismissed && !isStreamingActive && (
              <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-xl border border-[#24314B] bg-[#0D1424]/90 px-3 py-2 text-xs space-y-1">
                <div className="flex items-center gap-2 text-[#F5F7FB] font-medium">
                  <Hand className="w-3.5 h-3.5 text-[#2F8BFF]" />
                  <span>Touch Coordinate Calibration Surface</span>
                </div>
                <p className="text-[11px] font-mono tabular-nums text-[#8B97AB]">
                  {lastTouchCoord
                    ? `Last pointer: (${lastTouchCoord.x}, ${lastTouchCoord.y}) · ${lastTouchCoord.gesture ?? 'move'}`
                    : 'Click or drag anywhere to test 2800 × 1752 coordinate translation'}
                </p>
                <button
                  type="button"
                  onClick={() => setDiagnosticDismissed(false)}
                  className="pointer-events-auto text-[11px] text-[#63A5FF] hover:underline"
                >
                  Show Runtime Diagnostics
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact Action Strip Below Viewport (hidden during Immersive Mode) */}
      {!immersive && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Quick Android Hardware Navigation & Input Mode */}
          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F5F7FB]">Hardware &amp; Touch Input</h3>
              <span className="text-xs font-mono tabular-nums text-[#8B97AB]">
                Active pointers: {activePointersCount}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSendControl('navigation', 'back')}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => onSendControl('navigation', 'home')}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => onSendControl('navigation', 'recent_apps')}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                Recent Apps
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendControl('display', 'rotate', { rotation: ((prefs.rotation + 90) % 360) as 0 | 90 | 180 | 270 })
                }
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#2F8BFF]" />
                <span>Rotate</span>
              </button>
              <button
                type="button"
                onClick={onManualScreenshot}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5 transition-colors"
              >
                <Camera className="w-3.5 h-3.5 text-[#2F8BFF]" />
                <span>Screenshot</span>
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1424] border border-[#24314B]">
              {(['touch', 'multi_touch', 'mouse'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeInputMode(mode)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    inputMode === mode
                      ? 'bg-[#2F8BFF] text-[#F5F7FB]'
                      : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                  }`}
                >
                  {mode === 'touch' ? 'Touch Mode' : mode === 'multi_touch' ? 'Multi-Touch' : 'Mouse Mode'}
                </button>
              ))}
            </div>
          </div>

          {/* Screen Recording Controls */}
          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
                <Video className="w-4 h-4 text-[#2F8BFF]" />
                <span>Screen Recording</span>
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#8B97AB]">
                {recording.status === 'recording' ? 'REC · ' : ''}
                {formatDuration(recording.elapsedMs)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="stream-rec-quality" className="text-xs text-[#8B97AB]">
                Quality
              </label>
              <select
                id="stream-rec-quality"
                value={recordingQuality}
                onChange={(e) => setRecordingQuality(e.target.value as RecordingState['quality'])}
                disabled={recording.status === 'recording' || recording.status === 'paused'}
                className="flex-1 rounded-lg border border-[#24314B] bg-[#0D1424] px-2.5 py-1.5 text-xs text-[#F5F7FB]"
              >
                <option value="720p">720p Standard</option>
                <option value="1080p">1080p High</option>
                <option value="native">Native 2800 × 1752</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              {(recording.status === 'idle' || recording.status === 'stopped') && (
                <button
                  type="button"
                  onClick={() => onStartRecording(recordingQuality)}
                  className="px-3 py-1.5 rounded-lg bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Start Recording</span>
                </button>
              )}
              {recording.status === 'recording' && (
                <button
                  type="button"
                  onClick={onPauseRecording}
                  className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-[#F5F7FB] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
              )}
              {recording.status === 'paused' && (
                <button
                  type="button"
                  onClick={onResumeRecording}
                  className="px-3 py-1.5 rounded-lg bg-[#42D6A0]/20 border border-[#42D6A0]/40 text-[#42D6A0] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume</span>
                </button>
              )}
              {(recording.status === 'recording' || recording.status === 'paused') && (
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="px-3 py-1.5 rounded-lg bg-[#FF7B8C]/15 border border-[#FF7B8C]/40 text-[#FF7B8C] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              )}
              {recording.blobUrl && (
                <a
                  href={recording.blobUrl}
                  download={`moon-studio-recording-${Date.now()}.webm`}
                  className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-[#42D6A0] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              )}
            </div>
          </div>

          {/* Shake Screen Effect Controls */}
          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
                <Vibrate className="w-4 h-4 text-[#2F8BFF]" />
                <span>Shake Screen</span>
              </h3>
              <span className="text-xs text-[#8B97AB] font-mono tabular-nums">
                {shakeIntensityInput}px · {(shakeDurationInput / 1000).toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="shake-intensity" className="block text-[11px] text-[#8B97AB] mb-1">
                  Intensity (px)
                </label>
                <input
                  id="shake-intensity"
                  type="range"
                  min={2}
                  max={24}
                  value={shakeIntensityInput}
                  onChange={(e) => setShakeIntensityInput(Number(e.target.value))}
                  className="w-full accent-[#2F8BFF]"
                />
              </div>
              <div>
                <label htmlFor="shake-duration" className="block text-[11px] text-[#8B97AB] mb-1">
                  Duration (ms)
                </label>
                <input
                  id="shake-duration"
                  type="range"
                  min={400}
                  max={5000}
                  step={200}
                  value={shakeDurationInput}
                  onChange={(e) => setShakeDurationInput(Number(e.target.value))}
                  className="w-full accent-[#2F8BFF]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onStartShake(shakeIntensityInput, shakeDurationInput)}
                className="px-3 py-1.5 rounded-lg bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-xs font-medium transition-colors"
              >
                Start
              </button>
              <button
                type="button"
                onClick={onStopShake}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-[#F5F7FB] text-xs font-medium transition-colors"
              >
                Stop
              </button>
              <button
                type="button"
                onClick={() => {
                  setShakeIntensityInput(8);
                  setShakeDurationInput(1800);
                  onResetShake();
                }}
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#1A2844] text-[#8B97AB] text-xs font-medium transition-colors"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
