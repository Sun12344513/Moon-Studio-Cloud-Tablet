import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActivityEvent,
  DeviceSpec,
  FutureOsConfig,
  GuestAccount,
  GuestSession,
  InputMode,
  PerformanceMode,
  PublicAppConfig,
  RecordingState,
  RuntimeProbeResult,
  ScalingMode,
  ScreenShakeConfig,
  StreamStatus,
  SystemLogEntry,
  SystemTelemetry,
  UploadedFileRecord,
} from '../lib/types.ts';
import { GALAXY_TAB_S7_PLUS, FUTURE_OS_CONFIGS, TouchPointerTracker } from '../lib/touchEngine.ts';
import type { ToastItem } from '../components/ToastContainer.tsx';

export interface GuestRuntimePrefs {
  performanceMode: PerformanceMode;
  brightness: number;
  volume: number;
  rotation: 0 | 90 | 180 | 270;
  clipboardText: string;
}

const DEFAULT_PREFS: GuestRuntimePrefs = {
  performanceMode: 'balanced',
  brightness: 80,
  volume: 65,
  rotation: 0,
  clipboardText: '',
};

export function useMoonStudio() {
  const [initializing, setInitializing] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const [guest, setGuest] = useState<GuestAccount | null>(null);
  const [session, setSession] = useState<GuestSession | null>(null);
  const [sessions, setSessions] = useState<GuestSession[]>([]);

  const [device] = useState<DeviceSpec>(GALAXY_TAB_S7_PLUS);
  const [futureOsConfigs] = useState<FutureOsConfig[]>(FUTURE_OS_CONFIGS);
  const [appConfig, setAppConfig] = useState<PublicAppConfig | null>(null);
  const [probe, setProbe] = useState<RuntimeProbeResult | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [prefs, setPrefs] = useState<GuestRuntimePrefs>(DEFAULT_PREFS);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('disconnected');
  const [wsConnected, setWsConnected] = useState(false);

  const [files, setFiles] = useState<UploadedFileRecord[]>([]);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Interactive viewport state
  const [scalingMode, setScalingMode] = useState<ScalingMode>('fit');
  const [inputMode, setInputMode] = useState<InputMode>('multi_touch');
  const [showTouchReticle, setShowTouchReticle] = useState(true);
  const [inputPaused, setInputPaused] = useState(false);
  const [activePointersCount, setActivePointersCount] = useState(0);
  const [shakeConfig, setShakeConfig] = useState<ScreenShakeConfig>({
    enabled: false,
    intensityPx: 8,
    durationMs: 1800,
  });

  // Recording state
  const [recording, setRecording] = useState<RecordingState>({
    status: 'idle',
    quality: '1080p',
    startedAt: null,
    elapsedMs: 0,
    blobUrl: null,
    mimeType: null,
    sizeBytes: 0,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const lastAutoConnectAttemptRef = useRef<number>(0);
  const trackerRef = useRef<TouchPointerTracker>(new TouchPointerTracker(10));
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore close failure
      }
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const pushToast = useCallback(
    (title: string, variant: ToastItem['variant'] = 'info', message?: string) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, variant, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const authHeaders = useCallback(
    (extra?: Record<string, string>) => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'MoonStudio',
        ...(extra ?? {}),
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      return headers;
    },
    [token]
  );

  const refreshAllData = useCallback(
    async (activeToken?: string | null) => {
      const effectiveToken = activeToken ?? token;
      const headers: Record<string, string> = { 'X-Requested-With': 'MoonStudio' };
      if (effectiveToken) headers.Authorization = `Bearer ${effectiveToken}`;

      try {
        const [statusRes, filesRes, activityRes, sessionsRes] = await Promise.all([
          fetch('/api/device/status', { headers, credentials: 'include' }),
          fetch('/api/files', { headers, credentials: 'include' }),
          fetch('/api/activity', { headers, credentials: 'include' }),
          fetch('/api/auth/sessions', { headers, credentials: 'include' }),
        ]);

        if (statusRes.status === 401) {
          setGuest(null);
          setSession(null);
          setToken(null);
          return;
        }

        if (statusRes.ok) {
          const data = await statusRes.json();
          if (data.config) setAppConfig(data.config);
          setProbe(data.probe);
          setTelemetry(data.telemetry);
          if (data.prefs) setPrefs(data.prefs);
          setStreamStatus(data.probe?.streamStatus ?? 'disconnected');
        }
        if (filesRes.ok) {
          const fData = await filesRes.json();
          setFiles(fData.files ?? []);
        }
        if (activityRes.ok) {
          const aData = await activityRes.json();
          setActivities(aData.activities ?? []);
          setLogs(aData.logs ?? []);
        }
        if (sessionsRes.ok) {
          const sData = await sessionsRes.json();
          setSessions(sData.sessions ?? []);
        }
      } catch {
        pushToast('Server communication delayed', 'warning', 'Could not reach backend status endpoint.');
      }
    },
    [token, pushToast]
  );

  // Restore existing HttpOnly cookie session on initial load (or auto-provision with ?autostart=1)
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const res = await fetch('/api/auth/session?optional=1', { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated && data.guest && data.session && !cancelled) {
            setGuest(data.guest);
            setSession(data.session);
            setToken(data.token ?? null);
            if (data.prefs) setPrefs(data.prefs);
            await refreshAllData(data.token ?? null);
            return;
          }
        }

        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          const gRes = await fetch('/api/auth/guest', {
            method: 'POST',
            headers: { 'X-Requested-With': 'MoonStudio' },
            credentials: 'include',
          });
          if (gRes.ok && !cancelled) {
            const created = await gRes.json();
            setGuest(created.guest);
            setSession(created.session);
            setToken(created.token);
            await refreshAllData(created.token);
          }
        }
      } catch {
        // Stay on auth screen
      } finally {
        if (!cancelled) setInitializing(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, [refreshAllData]);

  // Connect authenticated WebSocket when guest session is active
  useEffect(() => {
    if (!guest || !token) {
      closePeerConnection();
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = async (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'auth:ok') {
          setWsConnected(true);
          if (msg.probe) {
            setProbe(msg.probe);
            if (!pcRef.current || pcRef.current.connectionState !== 'connected') {
              setStreamStatus(msg.probe.streamStatus);
            }
          }
          if (msg.telemetry) setTelemetry(msg.telemetry);
          if (msg.prefs) setPrefs(msg.prefs);
        } else if (msg.type === 'telemetry') {
          setTelemetry(msg.telemetry);
        } else if (msg.type === 'provisioning:progress') {
          if (msg.provisioning) {
            setProbe((prev) => (prev ? { ...prev, provisioning: msg.provisioning } : prev));
          }
        } else if (msg.type === 'runtime:status') {
          setProbe(msg.probe);
          if (!pcRef.current || pcRef.current.connectionState !== 'connected') {
            setStreamStatus(msg.probe.streamStatus);
          }
        } else if (msg.type === 'webrtc:answer') {
          const pc = pcRef.current;
          if (pc && msg.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            for (const ice of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => null);
            }
            pendingIceRef.current = [];
          }
        } else if (msg.type === 'webrtc:ice') {
          if (msg.candidate) {
            const pc = pcRef.current;
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => null);
            } else {
              pendingIceRef.current.push(msg.candidate);
            }
          }
        } else if (msg.type === 'webrtc:failed') {
          closePeerConnection();
          if (msg.probe) setProbe(msg.probe);
          setStreamStatus('webrtc_failed');
          pushToast('WebRTC stream unavailable', 'warning', msg.message);
        } else if (msg.type === 'touch:state') {
          setInputPaused(Boolean(msg.inputPaused));
          setActivePointersCount(Number(msg.activePointers ?? 0));
        } else if (msg.type === 'prefs:updated') {
          if (msg.prefs) setPrefs(msg.prefs);
          if (msg.telemetry) setTelemetry(msg.telemetry);
        } else if (msg.type === 'error' && msg.errorCode === 'GUEST_SESSION_EXPIRED') {
          closePeerConnection();
          setGuest(null);
          setSession(null);
          setToken(null);
          setAuthError(msg.message);
        }
      } catch {
        // Ignore malformed signaling frame
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
    };

    return () => {
      closePeerConnection();
      ws.close();
    };
  }, [guest, token, pushToast, closePeerConnection]);

  const createGuestSession = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'X-Requested-With': 'MoonStudio' },
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Unable to provision guest session.');
      }
      const created = await res.json();
      setGuest(created.guest);
      setSession(created.session);
      setToken(created.token);
      await refreshAllData(created.token);
      pushToast('Guest workspace ready', 'success', `${created.guest.displayName} active for 30 days.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start guest session.');
    } finally {
      setAuthLoading(false);
    }
  }, [refreshAllData, pushToast]);

  const terminateGuestAccount = useCallback(async () => {
    try {
      await fetch('/api/auth/guest', {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      });
    } finally {
      wsRef.current?.close();
      setGuest(null);
      setSession(null);
      setToken(null);
      setFiles([]);
      setActivities([]);
      setLogs([]);
      setSessions([]);
      pushToast('Guest workspace deleted', 'info', 'All temporary guest files and sessions were erased.');
    }
  }, [authHeaders, pushToast]);

  const revokeSession = useCallback(
    async (sessionId: string) => {
      const res = await fetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}/revoke`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.isCurrent) {
          setGuest(null);
          setSession(null);
          setToken(null);
          pushToast('Current session terminated', 'info');
        } else {
          await refreshAllData();
          pushToast('Session revoked', 'success');
        }
      }
    },
    [authHeaders, refreshAllData, pushToast]
  );

  const probeRuntime = useCallback(async () => {
    setStreamStatus('connecting');
    try {
      const res = await fetch('/api/device/probe', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setProbe(data.probe);
        setStreamStatus(data.probe.streamStatus);
        if (data.probe.runtimeStatus === 'available') {
          pushToast('Android 13 runtime connected', 'success', data.probe.diagnosticMessage);
        } else {
          pushToast('Android runtime unavailable', 'warning', data.probe.diagnosticMessage);
        }
        await refreshAllData();
      }
    } catch {
      setStreamStatus('disconnected');
      pushToast('Server probe failed', 'error');
    }
  }, [authHeaders, refreshAllData, pushToast]);

  const attemptWebRtcConnect = useCallback(async () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      pushToast('Signaling socket disconnected', 'error', 'Re-establishing WebSocket connection first.');
      return;
    }

    closePeerConnection();
    setStreamStatus('connecting');

    try {
      const pc = new RTCPeerConnection();
      pcRef.current = pc;

      pc.addTransceiver('video', { direction: 'recvonly' });

      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          void videoEl.play().catch(() => null);
        }
        setStreamStatus('streaming');
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'webrtc:ice',
              candidate: event.candidate.toJSON(),
            })
          );
        }
      };

      pc.onconnectionstatechange = () => {
        if (pcRef.current !== pc) return;
        if (pc.connectionState === 'connected') {
          setStreamStatus('streaming');
          void refreshAllData();
        } else if (pc.connectionState === 'failed') {
          setStreamStatus('webrtc_failed');
          closePeerConnection();
        } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
          setStreamStatus('disconnected');
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsRef.current.send(
        JSON.stringify({
          type: 'webrtc:offer',
          sdp: pc.localDescription,
        })
      );
    } catch (err) {
      closePeerConnection();
      setStreamStatus('webrtc_failed');
      pushToast(
        'WebRTC setup error',
        'error',
        err instanceof Error ? err.message : 'Could not initialize browser RTCPeerConnection.'
      );
    }
  }, [closePeerConnection, pushToast, refreshAllData]);

  // Auto-initiate real WebRTC connection as soon as Android 13 VM boots
  useEffect(() => {
    if (!wsConnected || !probe?.serviceStatuses.androidDeviceBooted) return;
    if (pcRef.current && (pcRef.current.connectionState === 'connected' || pcRef.current.connectionState === 'connecting')) {
      return;
    }
    const now = Date.now();
    if (now - lastAutoConnectAttemptRef.current < 8000) return;
    lastAutoConnectAttemptRef.current = now;
    void attemptWebRtcConnect();
  }, [wsConnected, probe?.serviceStatuses.androidDeviceBooted, attemptWebRtcConnect]);

  const retryProvisioning = useCallback(async () => {
    try {
      const res = await fetch('/api/device/provision/retry', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.probe) {
          setProbe(data.probe);
        }
        pushToast('Provisioning triggered', 'info', 'Automatic Android 13 provisioning pipeline started.');
      }
    } catch {
      pushToast('Provisioning trigger failed', 'error', 'Could not reach backend provisioning endpoint.');
    }
  }, [authHeaders, pushToast]);

  const sendDeviceControl = useCallback(
    async (category: string, action: string, payload?: Record<string, unknown>) => {
      if (category === 'display' && action === 'brightness' && typeof payload?.brightness === 'number') {
        setPrefs((p) => ({ ...p, brightness: Number(payload.brightness) }));
      }
      if (category === 'display' && action === 'rotate' && typeof payload?.rotation === 'number') {
        setPrefs((p) => ({ ...p, rotation: Number(payload.rotation) as 0 | 90 | 180 | 270 }));
      }
      if (category === 'clipboard' && action === 'sync' && typeof payload?.text === 'string') {
        setPrefs((p) => ({ ...p, clipboardText: String(payload.text) }));
      }

      try {
        const res = await fetch('/api/device/control', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({ category, action, payload }),
        });
        const data = await res.json();
        if (!res.ok) {
          pushToast('Action requires Android runtime', 'warning', data.message);
        } else {
          pushToast(`Executed ${action}`, 'success', data.message);
        }
        await refreshAllData();
        return { ok: res.ok, ...data };
      } catch {
        pushToast('Control command failed', 'error', 'Could not reach backend control service.');
        return { ok: false };
      }
    },
    [authHeaders, refreshAllData, pushToast]
  );

  const changePerformanceMode = useCallback(
    async (mode: PerformanceMode) => {
      setPrefs((p) => ({ ...p, performanceMode: mode }));
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stream:mode', mode }));
      }
      const res = await fetch('/api/device/performance-mode', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ mode }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.telemetry) setTelemetry(data.telemetry);
        pushToast('Performance mode updated', 'success', `Active streaming profile: ${mode.replace('_', ' ')}`);
      }
    },
    [authHeaders, pushToast]
  );

  // Emergency touch controls
  const cancelAllTouches = useCallback(() => {
    const events = trackerRef.current.cancelAllTouches();
    setActivePointersCount(0);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      for (const evt of events) {
        wsRef.current.send(JSON.stringify({ type: 'touch:pointer', event: evt }));
      }
    }
    pushToast('All active touches cancelled', 'info', 'Released every active pointer on the touch controller.');
  }, [pushToast]);

  const releaseAllPointers = useCallback(() => {
    cancelAllTouches();
  }, [cancelAllTouches]);

  const resetTouchController = useCallback(() => {
    const events = trackerRef.current.resetController();
    setInputPaused(false);
    setActivePointersCount(0);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      for (const evt of events) {
        wsRef.current.send(JSON.stringify({ type: 'touch:pointer', event: evt }));
      }
      wsRef.current.send(JSON.stringify({ type: 'touch:resume_input' }));
    }
    pushToast('Touch controller reset', 'success', 'Pointer state and gesture recognizers re-initialized.');
  }, [pushToast]);

  const stopInput = useCallback(() => {
    trackerRef.current.stopInput();
    setInputPaused(true);
    setActivePointersCount(0);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'touch:stop_input' }));
    }
    pushToast('Input paused', 'warning', 'Touch and pointer dispatch suspended.');
  }, [pushToast]);

  const resumeInput = useCallback(() => {
    trackerRef.current.resumeInput();
    setInputPaused(false);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'touch:resume_input' }));
    }
    pushToast('Input resumed', 'success', 'Touch controller accepting pointer events.');
  }, [pushToast]);

  // Shake screen effect (purely visual, never dispatches Android touch events)
  const startShake = useCallback((intensityPx: number, durationMs: number) => {
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    setShakeConfig({ enabled: true, intensityPx, durationMs });
    shakeTimerRef.current = window.setTimeout(() => {
      setShakeConfig((prev) => ({ ...prev, enabled: false }));
    }, durationMs);
  }, []);

  const stopShake = useCallback(() => {
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    setShakeConfig((prev) => ({ ...prev, enabled: false }));
  }, []);

  const resetShake = useCallback(() => {
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    setShakeConfig({ enabled: false, intensityPx: 8, durationMs: 1800 });
  }, []);

  // Screen recording using real MediaRecorder on active <video> MediaStream
  const startRecording = useCallback(
    (quality: RecordingState['quality']) => {
      const videoEl = videoRef.current;
      const stream = videoEl?.srcObject as MediaStream | null;
      if (!stream || stream.getVideoTracks().length === 0) {
        pushToast(
          'Live Android stream required',
          'warning',
          'Screen recording captures real WebRTC video tracks. Connect an Android 13 runtime before recording.'
        );
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        pushToast('MediaRecorder unsupported', 'error', 'This browser cannot encode WebM streams.');
        return;
      }

      const bitrate = quality === 'native' ? 10_000_000 : quality === '1080p' ? 5_000_000 : 2_500_000;
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';

      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const blobUrl = URL.createObjectURL(blob);
        setRecording((prev) => ({
          ...prev,
          status: 'stopped',
          blobUrl,
          mimeType,
          sizeBytes: blob.size,
        }));
        pushToast('Recording saved', 'success', 'Stream capture ready to download.');
      };

      recorder.start(500);
      const startedAt = Date.now();
      setRecording({
        status: 'recording',
        quality,
        startedAt,
        elapsedMs: 0,
        blobUrl: null,
        mimeType,
        sizeBytes: 0,
      });

      recordingTimerRef.current = window.setInterval(() => {
        setRecording((prev) =>
          prev.status === 'recording' ? { ...prev, elapsedMs: prev.elapsedMs + 250 } : prev
        );
      }, 250);
    },
    [pushToast]
  );

  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      setRecording((prev) => ({ ...prev, status: 'paused' }));
    }
  }, []);

  const resumeRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      setRecording((prev) => ({ ...prev, status: 'recording' }));
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  // File manager operations
  const deleteFile = useCallback(
    async (fileId: string) => {
      const res = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        setFiles((prev) => prev.filter((f) => f.fileId !== fileId));
        pushToast('File deleted', 'info');
      }
    },
    [authHeaders, pushToast]
  );

  const installApk = useCallback(
    async (fileId: string) => {
      const res = await fetch(`/api/files/${encodeURIComponent(fileId)}/install-apk`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
      });
      const data = await res.json();
      if (data.file) {
        setFiles((prev) => prev.map((f) => (f.fileId === fileId ? data.file : f)));
      }
      if (!res.ok) {
        pushToast('APK installation blocked', 'warning', data.message);
      } else {
        pushToast('APK installed', 'success', data.message);
      }
      await refreshAllData();
      return { ok: res.ok, message: data.message };
    },
    [authHeaders, refreshAllData, pushToast]
  );

  const addUploadedFile = useCallback((record: UploadedFileRecord) => {
    setFiles((prev) => [record, ...prev.filter((f) => f.fileId !== record.fileId)]);
  }, []);

  return {
    initializing,
    authLoading,
    authError,
    token,
    guest,
    session,
    sessions,
    device,
    futureOsConfigs,
    appConfig,
    probe,
    telemetry,
    prefs,
    streamStatus,
    wsConnected,
    files,
    activities,
    logs,
    toasts,
    dismissToast,
    pushToast,
    scalingMode,
    setScalingMode,
    inputMode,
    setInputMode,
    showTouchReticle,
    setShowTouchReticle,
    inputPaused,
    activePointersCount,
    shakeConfig,
    startShake,
    stopShake,
    resetShake,
    recording,
    setRecording,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    videoRef,
    trackerRef,
    wsRef,
    createGuestSession,
    terminateGuestAccount,
    revokeSession,
    probeRuntime,
    retryProvisioning,
    attemptWebRtcConnect,
    sendDeviceControl,
    changePerformanceMode,
    cancelAllTouches,
    releaseAllPointers,
    resetTouchController,
    stopInput,
    resumeInput,
    refreshAllData,
    addUploadedFile,
    deleteFile,
    installApk,
    authHeaders,
  };
}
  