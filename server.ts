import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  authenticateToken,
  clearSessionCookie,
  createGuestIdentity,
  extractBearerToken,
  requireGuestAuth,
  setSessionCookie,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { appConfig, getPublicAppConfig } from './server/config.ts';
import { androidRuntime } from './server/androidRuntime.ts';
import { createFileRouter } from './server/fileService.ts';
import { store } from './server/store.ts';
import { attachWebSocketServer } from './server/wsServer.ts';
import { GALAXY_TAB_S7_PLUS, FUTURE_OS_CONFIGS } from './src/lib/touchEngine.ts';
import type { PerformanceMode } from './src/lib/types.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Public health, zero-config state, and device metadata
  app.get('/api/health', async (_req, res) => {
    const probe = await androidRuntime.probeRuntime();
    res.json({
      status: 'ok',
      brand: appConfig.appName,
      config: getPublicAppConfig(appConfig),
      device: GALAXY_TAB_S7_PLUS,
      futureOsConfigs: FUTURE_OS_CONFIGS,
      probe,
    });
  });

  // Authentication endpoints
  app.post('/api/auth/login', (_req, res) => {
    res.status(501).json({
      comingSoon: true,
      message: 'Standard account login is coming soon. Please use Guest Access to launch your isolated cloud workspace.',
    });
  });

  app.post('/api/auth/register', (_req, res) => {
    res.status(501).json({
      comingSoon: true,
      message: 'Account registration is coming soon. Guest Access provides an immediate 30-day workspace.',
    });
  });

  app.post('/api/auth/guest', (req, res) => {
    const userAgent = String(req.headers['user-agent'] ?? 'Unknown Browser');
    const created = createGuestIdentity(userAgent);
    setSessionCookie(res, created.token, created.guest.expiresAt);
    res.status(201).json(created);
  });

  app.get('/api/auth/session', (req: AuthenticatedRequest, res, next) => {
    if (req.query.optional === '1') {
      const token = extractBearerToken(req);
      if (!token) {
        res.json({ authenticated: false });
        return;
      }
      const auth = authenticateToken(token);
      if (!auth) {
        clearSessionCookie(res);
        res.json({ authenticated: false });
        return;
      }
      store.touchSession(auth.session.sessionId);
      res.json({
        authenticated: true,
        guest: auth.guest,
        session: auth.session,
        token,
        prefs: store.getPrefs(auth.guest.guestId),
      });
      return;
    }
    return requireGuestAuth(req, res, next);
  }, (req: AuthenticatedRequest, res) => {
    const guest = req.guest!;
    const session = req.session!;
    const token = extractBearerToken(req);
    store.touchSession(session.sessionId);
    res.json({
      authenticated: true,
      guest,
      session,
      token,
      prefs: store.getPrefs(guest.guestId),
    });
  });

  app.get('/api/auth/sessions', requireGuestAuth, (req: AuthenticatedRequest, res) => {
    const sessions = store.listSessionsForGuest(req.guest!.guestId);
    res.json({ sessions, currentSessionId: req.session!.sessionId });
  });

  app.post('/api/auth/sessions/:sessionId/revoke', requireGuestAuth, (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const sessionId = String(req.params.sessionId);
    const revoked = store.revokeSession(guestId, sessionId);
    if (!revoked) {
      res.status(404).json({ message: 'Session not found in your guest account.' });
      return;
    }
    const isCurrent = sessionId === req.session!.sessionId;
    if (isCurrent) {
      clearSessionCookie(res);
    }
    store.addActivity(guestId, {
      category: 'security',
      action: 'Revoked session',
      detail: `Terminated session ${sessionId}`,
      status: 'warning',
    });
    res.json({ revoked: true, isCurrent });
  });

  app.delete('/api/auth/guest', requireGuestAuth, (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    store.deleteGuest(guestId);
    clearSessionCookie(res);
    res.json({ deleted: true });
  });

  // Device, runtime & telemetry endpoints
  app.get('/api/device/status', requireGuestAuth, async (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const probe = await androidRuntime.probeRuntime();
    const prefs = store.getPrefs(guestId);
    const telemetry = androidRuntime.getHostTelemetry(prefs.performanceMode);
    res.json({
      config: getPublicAppConfig(appConfig),
      device: GALAXY_TAB_S7_PLUS,
      futureOsConfigs: FUTURE_OS_CONFIGS,
      probe,
      telemetry,
      prefs,
    });
  });

  app.post('/api/device/probe', requireGuestAuth, async (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const probe = await androidRuntime.probeRuntime();
    store.addLog(guestId, {
      level: probe.runtimeStatus === 'available' ? 'INFO' : 'WARN',
      source: 'runtime',
      message: `Runtime probe completed: ${probe.runtimeStatus} — ${probe.diagnosticMessage}`,
    });
    res.json({ probe });
  });

  app.post('/api/device/provision/retry', requireGuestAuth, async (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const provisioning = await androidRuntime.retryProvisioning();
    const probe = await androidRuntime.probeRuntime();
    store.addActivity(guestId, {
      category: 'device',
      action: 'Provisioning retry',
      detail: `Triggered automatic non-KVM Android 13 provisioning (${provisioning.state})`,
      status: 'ok',
    });
    res.json({ provisioning, probe });
  });

  app.post('/api/device/vm/restart', requireGuestAuth, async (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    await androidRuntime.restartVirtualMachine();
    const probe = await androidRuntime.probeRuntime();
    store.addActivity(guestId, {
      category: 'device',
      action: 'VM restart',
      detail: 'Restarting Samsung Galaxy Tab S7+ (Android 13) non-KVM VM',
      status: 'ok',
    });
    res.json({ ok: true, probe });
  });

  app.post('/api/device/control', requireGuestAuth, async (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const category = String(req.body?.category ?? '');
    const action = String(req.body?.action ?? '');
    const payload = (req.body?.payload as Record<string, unknown> | undefined) ?? undefined;

    if (!category || !action) {
      res.status(400).json({ message: 'Control category and action are required.' });
      return;
    }

    if (category === 'display' && action === 'brightness' && typeof payload?.brightness === 'number') {
      store.updatePrefs(guestId, { brightness: Math.max(0, Math.min(100, payload.brightness)) });
    }
    if (category === 'display' && action === 'rotate' && [0, 90, 180, 270].includes(Number(payload?.rotation))) {
      store.updatePrefs(guestId, { rotation: Number(payload?.rotation) as 0 | 90 | 180 | 270 });
    }
    if (category === 'clipboard' && action === 'sync' && typeof payload?.text === 'string') {
      store.updatePrefs(guestId, { clipboardText: payload.text.slice(0, 8192) });
    }

    const result = await androidRuntime.executeAdbControl(guestId, category, action, payload);
    if (!result.ok) {
      res.status(503).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/device/performance-mode', requireGuestAuth, (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    const mode = String(req.body?.mode ?? '') as PerformanceMode;
    if (!['balanced', 'smooth', 'low_bandwidth', 'high_quality'].includes(mode)) {
      res.status(400).json({ message: 'Invalid performance mode.' });
      return;
    }
    const prefs = store.updatePrefs(guestId, { performanceMode: mode });
    const telemetry = androidRuntime.getHostTelemetry(mode);
    store.addActivity(guestId, {
      category: 'stream',
      action: 'Changed performance mode',
      detail: `Selected ${mode} streaming configuration`,
      status: 'ok',
    });
    res.json({ prefs, telemetry });
  });

  app.get('/api/activity', requireGuestAuth, (req: AuthenticatedRequest, res) => {
    const guestId = req.guest!.guestId;
    res.json({
      activities: store.listActivities(guestId),
      logs: store.listLogs(guestId),
    });
  });

  // Isolated file transfer & APK validation routes
  app.use('/api/files', createFileRouter());

  // Error handler for multer file size limits
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err.message?.includes('File too large')) {
      res.status(413).json({
        errorCode: 'FILE_UPLOAD_FAILURE',
        message: 'File exceeds the 50 MB maximum upload limit.',
      });
      return;
    }
    res.status(500).json({
      errorCode: 'SERVER_UNAVAILABLE',
      message: err.message || 'Internal server error',
    });
  });

  const server = http.createServer(app);
  attachWebSocketServer(server);
  await androidRuntime.initialize();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(appConfig.appPort, appConfig.appHost, () => {
    console.log(`${appConfig.appName} listening on http://${appConfig.appHost}:${appConfig.appPort} (${appConfig.operatingMode})`);
    androidRuntime.startAutoProvisioning();
  });
}

startServer().catch((err) => {
  console.error('Failed to start Moon Studio server:', err);
  process.exit(1);
});
