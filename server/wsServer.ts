import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { authenticateToken } from './auth.ts';
import { androidRuntime } from './androidRuntime.ts';
import { store } from './store.ts';
import { webrtcBridge } from './webrtcBridge.ts';
import type { PerformanceMode } from '../src/lib/types.ts';

interface ClientMeta {
  guestId: string;
  sessionId: string;
  role: 'viewer' | 'producer';
  activePointers: Map<number, { x: number; y: number }>;
  inputPaused: boolean;
}

export function attachWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const clients = new Map<WebSocket, ClientMeta>();
  const producerSockets = new Set<WebSocket>();

  androidRuntime.setInternalSignalingState(true, 0);

  const syncSignalingState = () => {
    androidRuntime.setInternalSignalingState(true, producerSockets.size);
  };

  const sendJson = (ws: WebSocket, payload: Record<string, unknown>) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const findViewerBySessionId = (targetSessionId: string): WebSocket | null => {
    for (const [sock, client] of clients.entries()) {
      if (client.sessionId === targetSessionId && client.role === 'viewer') {
        return sock;
      }
    }
    return null;
  };

  // Push live provisioning & VM runtime status updates to connected viewers
  let lastBroadcastKey = '';
  const unsubscribeStatus = androidRuntime.onStatusChange((probe) => {
    if (clients.size === 0) return;
    const key = [
      probe.runtimeStatus,
      probe.streamStatus,
      probe.provisioning?.state ?? '',
      probe.provisioning?.percent ?? '',
      probe.serviceStatuses.androidDeviceBooted,
      probe.serviceStatuses.webrtcConnected,
      probe.diagnosticMessage,
    ].join('|');
    if (key === lastBroadcastKey) return;
    lastBroadcastKey = key;

    for (const [sock, meta] of clients.entries()) {
      if (meta.role === 'viewer') {
        sendJson(sock, { type: 'runtime:status', probe });
        if (probe.provisioning) {
          sendJson(sock, { type: 'provisioning:progress', provisioning: probe.provisioning });
        }
      }
    }
  });

  // Lightweight telemetry interval only runs when clients are connected
  const telemetryInterval = setInterval(() => {
    if (clients.size === 0) return;
    for (const [ws, meta] of clients.entries()) {
      const guest = store.getGuest(meta.guestId);
      const session = store.getSession(meta.sessionId);
      if (!guest || !session) {
        sendJson(ws, {
          type: 'error',
          errorCode: 'GUEST_SESSION_EXPIRED',
          message: 'Guest session expired or revoked.',
        });
        ws.close(4001, 'Session expired');
        clients.delete(ws);
        void webrtcBridge.closeViewer(meta.sessionId);
        if (producerSockets.delete(ws)) syncSignalingState();
        continue;
      }

      const prefs = store.getPrefs(meta.guestId);
      const telemetry = androidRuntime.getHostTelemetry(prefs.performanceMode);
      sendJson(ws, { type: 'telemetry', telemetry });
    }
  }, 3000);
  telemetryInterval.unref();

  wss.on('close', () => {
    unsubscribeStatus();
    clearInterval(telemetryInterval);
  });

  wss.on('connection', (ws) => {
    let authenticated = false;

    const authTimeout = setTimeout(() => {
      if (!authenticated) {
        sendJson(ws, {
          type: 'error',
          errorCode: 'GUEST_SESSION_EXPIRED',
          message: 'WebSocket authentication timed out.',
        });
        ws.close(4001, 'Auth timeout');
      }
    }, 5000);

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const auth = authenticateToken(token);
        if (!auth) {
          sendJson(ws, {
            type: 'error',
            errorCode: 'GUEST_SESSION_EXPIRED',
            message: 'Invalid or expired guest token.',
          });
          ws.close(4001, 'Unauthorized');
          return;
        }

        authenticated = true;
        clearTimeout(authTimeout);
        clients.set(ws, {
          guestId: auth.guest.guestId,
          sessionId: auth.session.sessionId,
          role: 'viewer',
          activePointers: new Map(),
          inputPaused: false,
        });

        store.touchSession(auth.session.sessionId);
        const probe = await androidRuntime.probeRuntime();
        const prefs = store.getPrefs(auth.guest.guestId);
        const telemetry = androidRuntime.getHostTelemetry(prefs.performanceMode);

        sendJson(ws, {
          type: 'auth:ok',
          guestId: auth.guest.guestId,
          sessionId: auth.session.sessionId,
          probe,
          telemetry,
          prefs,
        });
        sendJson(ws, {
          type: 'touch:ready',
          maxPointers: 10,
          resolution: { width: 2800, height: 1752 },
        });
        return;
      }

      if (!authenticated) return;
      const meta = clients.get(ws);
      if (!meta) return;

      if (!store.getSession(meta.sessionId)) {
        sendJson(ws, {
          type: 'error',
          errorCode: 'GUEST_SESSION_EXPIRED',
          message: 'Guest session expired or revoked.',
        });
        ws.close(4001, 'Expired');
        return;
      }

      switch (msg.type) {
        case 'runtime:probe': {
          const probe = await androidRuntime.probeRuntime();
          sendJson(ws, { type: 'runtime:status', probe });
          break;
        }

        case 'webrtc:producer_register': {
          meta.role = 'producer';
          producerSockets.add(ws);
          syncSignalingState();
          const probe = await androidRuntime.probeRuntime();
          sendJson(ws, { type: 'webrtc:producer_ack', producerCount: producerSockets.size, probe });
          for (const [sock, client] of clients.entries()) {
            if (client.role === 'viewer') {
              sendJson(sock, { type: 'runtime:status', probe });
            }
          }
          break;
        }

        case 'webrtc:offer': {
          const probe = await androidRuntime.probeRuntime();
          const internalProducer = producerSockets.values().next().value as WebSocket | undefined;

          if (probe.runtimeStatus === 'available' && internalProducer && internalProducer.readyState === WebSocket.OPEN) {
            sendJson(internalProducer, {
              type: 'webrtc:offer',
              fromSessionId: meta.sessionId,
              sdp: msg.sdp,
            });
            sendJson(ws, {
              type: 'webrtc:signaling_ready',
              mode: 'internal_ws',
              signalingPath: '/ws',
            });
          } else if (probe.runtimeStatus === 'available') {
            const rawSdp = msg.sdp as { type?: string; sdp?: string } | string | undefined;
            const offerObj =
              typeof rawSdp === 'string'
                ? ({ type: 'offer', sdp: rawSdp } as const)
                : rawSdp && typeof rawSdp.sdp === 'string'
                ? ({ type: 'offer', sdp: rawSdp.sdp } as const)
                : null;

            if (!offerObj || !offerObj.sdp.includes('v=0')) {
              sendJson(ws, {
                type: 'webrtc:failed',
                errorCode: 'WEBRTC_CONNECTION_FAILURE',
                message: 'Valid browser WebRTC SDP offer is required to negotiate media stream.',
                probe,
              });
              break;
            }

            try {
              const prefs = store.getPrefs(meta.guestId);
              const started = await webrtcBridge.ensureMediaPipeline(prefs.performanceMode);
              if (!started) {
                sendJson(ws, {
                  type: 'webrtc:failed',
                  errorCode: 'WEBRTC_CONNECTION_FAILURE',
                  message: 'Android Emulator gRPC display capture endpoint is unavailable.',
                  probe,
                });
                break;
              }
              await webrtcBridge.handleViewerOffer(meta.sessionId, meta.guestId, offerObj, (signal) =>
                sendJson(ws, signal)
              );
              sendJson(ws, {
                type: 'webrtc:signaling_ready',
                mode: 'internal_ws',
                signalingPath: '/ws',
              });
            } catch (err) {
              sendJson(ws, {
                type: 'webrtc:failed',
                errorCode: 'WEBRTC_CONNECTION_FAILURE',
                message: err instanceof Error ? err.message : 'WebRTC negotiation failed.',
                probe,
              });
            }
          } else {
            store.addLog(meta.guestId, {
              level: 'WARN',
              source: 'webrtc',
              message: `WebRTC stream requested while Android VM status is "${probe.runtimeStatus}": ${probe.diagnosticMessage}`,
            });
            sendJson(ws, {
              type: 'webrtc:failed',
              errorCode: probe.errorCode ?? 'ANDROID_RUNTIME_UNAVAILABLE',
              message: probe.diagnosticMessage,
              probe,
            });
          }
          break;
        }

        case 'webrtc:answer': {
          if (meta.role !== 'producer') break;
          const targetSessionId = typeof msg.targetSessionId === 'string' ? msg.targetSessionId : '';
          const viewer = findViewerBySessionId(targetSessionId);
          if (viewer) {
            sendJson(viewer, { type: 'webrtc:answer', sdp: msg.sdp });
          }
          break;
        }

        case 'webrtc:ice': {
          if (meta.role === 'producer') {
            const targetSessionId = typeof msg.targetSessionId === 'string' ? msg.targetSessionId : '';
            const viewer = findViewerBySessionId(targetSessionId);
            if (viewer) {
              sendJson(viewer, { type: 'webrtc:ice', candidate: msg.candidate });
            }
          } else {
            const internalProducer = producerSockets.values().next().value as WebSocket | undefined;
            if (internalProducer && internalProducer.readyState === WebSocket.OPEN) {
              sendJson(internalProducer, {
                type: 'webrtc:ice',
                fromSessionId: meta.sessionId,
                candidate: msg.candidate,
              });
            } else {
              await webrtcBridge.handleViewerIce(meta.sessionId, msg.candidate);
            }
          }
          break;
        }

        case 'touch:pointer': {
          const event = msg.event as Record<string, unknown> | undefined;
          if (!event) break;
          const eventType = String(event.type || '');
          const pointerId = Math.max(0, Math.min(9, Number(event.pointerId ?? 0)));
          const x = Number(event.x ?? 0);
          const y = Number(event.y ?? 0);

          if (eventType === 'cancel_all') {
            const releaseTouches = Array.from(meta.activePointers.entries()).map(([id, pos]) => ({
              identifier: id,
              x: pos.x,
              y: pos.y,
              pressure: 0,
            }));
            meta.activePointers.clear();
            if (releaseTouches.length > 0 && androidRuntime.getCachedProbe()?.runtimeStatus === 'available') {
              void webrtcBridge.sendTouch(releaseTouches);
            }
            store.addLog(meta.guestId, {
              level: 'INFO',
              source: 'touch',
              message: 'Emergency touch release executed: all active Android touch pointers cleared.',
            });
            sendJson(ws, { type: 'touch:ack', cleared: true, activePointers: 0 });
            break;
          }

          if (meta.inputPaused) {
            sendJson(ws, { type: 'touch:blocked', reason: 'Input is currently paused by user.' });
            break;
          }

          if (eventType === 'down' || eventType === 'move') {
            meta.activePointers.set(pointerId, { x, y });
          }

          const probe = androidRuntime.getCachedProbe();
          let dispatchedToAndroid = false;

          if (probe?.runtimeStatus === 'available') {
            const internalProducer = producerSockets.values().next().value as WebSocket | undefined;
            if (internalProducer && internalProducer.readyState === WebSocket.OPEN) {
              sendJson(internalProducer, {
                type: 'touch:pointer',
                fromSessionId: meta.sessionId,
                event,
              });
              dispatchedToAndroid = true;
            } else {
              const touches: Array<{ identifier: number; x: number; y: number; pressure: number }> = [];
              if (eventType === 'up' || eventType === 'cancel') {
                touches.push({ identifier: pointerId, x, y, pressure: 0 });
                meta.activePointers.delete(pointerId);
              }
              for (const [id, pos] of meta.activePointers.entries()) {
                if ((eventType === 'up' || eventType === 'cancel') && id === pointerId) continue;
                touches.push({ identifier: id, x: pos.x, y: pos.y, pressure: 512 });
              }
              if (touches.length > 0) {
                dispatchedToAndroid = await webrtcBridge.sendTouch(touches);
              }
            }
          } else if (eventType === 'up' || eventType === 'cancel') {
            meta.activePointers.delete(pointerId);
          }

          sendJson(ws, {
            type: 'touch:telemetry',
            dispatchedToAndroid,
            activePointers: meta.activePointers.size,
            x,
            y,
          });
          break;
        }

        case 'touch:stop_input': {
          meta.inputPaused = true;
          const releaseTouches = Array.from(meta.activePointers.entries()).map(([id, pos]) => ({
            identifier: id,
            x: pos.x,
            y: pos.y,
            pressure: 0,
          }));
          meta.activePointers.clear();
          if (releaseTouches.length > 0 && androidRuntime.getCachedProbe()?.runtimeStatus === 'available') {
            void webrtcBridge.sendTouch(releaseTouches);
          }
          store.addActivity(meta.guestId, {
            category: 'touch',
            action: 'Stopped touch input',
            detail: 'Released all pointers and paused input dispatch.',
            status: 'warning',
          });
          sendJson(ws, { type: 'touch:state', inputPaused: true, activePointers: 0 });
          break;
        }

        case 'touch:resume_input': {
          meta.inputPaused = false;
          store.addActivity(meta.guestId, {
            category: 'touch',
            action: 'Resumed touch input',
            detail: 'Touch controller active.',
            status: 'ok',
          });
          sendJson(ws, { type: 'touch:state', inputPaused: false, activePointers: meta.activePointers.size });
          break;
        }

        case 'stream:mode': {
          const mode = String(msg.mode || 'balanced') as PerformanceMode;
          if (['balanced', 'smooth', 'low_bandwidth', 'high_quality'].includes(mode)) {
            const prefs = store.updatePrefs(meta.guestId, { performanceMode: mode });
            if (webrtcBridge.getMetrics().streamingActive) {
              await webrtcBridge.ensureMediaPipeline(mode);
            }
            const telemetry = androidRuntime.getHostTelemetry(mode);
            store.addActivity(meta.guestId, {
              category: 'stream',
              action: 'Updated performance mode',
              detail: `Switched streaming profile to ${mode}.`,
              status: 'ok',
            });
            sendJson(ws, { type: 'prefs:updated', prefs, telemetry });
          }
          break;
        }

        case 'device:control': {
          const category = String(msg.category || '');
          const action = String(msg.action || '');
          const payload = (msg.payload as Record<string, unknown> | undefined) ?? undefined;
          const result = await androidRuntime.executeAdbControl(meta.guestId, category, action, payload);
          sendJson(ws, { type: 'device:control_result', category, action, ...result });
          break;
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const closingMeta = clients.get(ws);
      clients.delete(ws);
      if (closingMeta) {
        void webrtcBridge.closeViewer(closingMeta.sessionId);
      }
      if (producerSockets.delete(ws)) {
        syncSignalingState();
      }
    });
  });

  return wss;
}
