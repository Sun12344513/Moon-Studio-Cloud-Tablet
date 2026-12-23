import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { computeGuestExpiration, isGuestExpired } from '../src/lib/guestPolicy.ts';
import { GALAXY_TAB_S7_PLUS } from '../src/lib/touchEngine.ts';
import type { GuestAccount, GuestSession } from '../src/lib/types.ts';
import { appConfig } from './config.ts';
import { store } from './store.ts';

const SIGNING_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface TokenPayload {
  guestId: string;
  sessionId: string;
  expiresAt: number;
}

export interface AuthenticatedRequest extends Request {
  guest?: GuestAccount;
  session?: GuestSession;
}

export function signSessionToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  const expected = crypto.createHmac('sha256', SIGNING_KEY).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.guestId || !parsed.sessionId || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    if (isGuestExpired(parsed.expiresAt)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'moonstudio_session';

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === 'string') {
    const cookies = cookieHeader.split(';');
    for (const entry of cookies) {
      const idx = entry.indexOf('=');
      if (idx === -1) continue;
      const name = entry.slice(0, idx).trim();
      if (name === SESSION_COOKIE_NAME) {
        return decodeURIComponent(entry.slice(idx + 1).trim());
      }
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, expiresAt: number): void {
  const maxAgeSec = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${maxAgeSec}`,
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

export function authenticateToken(token: string): { guest: GuestAccount; session: GuestSession } | null {
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const guest = store.getGuest(payload.guestId);
  if (!guest || isGuestExpired(guest.expiresAt)) return null;

  const session = store.getSession(payload.sessionId);
  if (!session || session.guestId !== guest.guestId || session.revoked || isGuestExpired(session.expiresAt)) {
    return null;
  }

  return { guest, session };
}

export function requireGuestAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const hasBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());

  if (!hasBearer && isMutation) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
    const originMatchesHost =
      typeof origin === 'string' && host.length > 0 && origin.endsWith(`://${host}`);
    if (requestedWith !== 'MoonStudio' && !originMatchesHost) {
      res.status(403).json({
        errorCode: 'GUEST_SESSION_EXPIRED',
        message: 'Cross-origin state mutation blocked.',
      });
      return;
    }
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      errorCode: 'GUEST_SESSION_EXPIRED',
      message: 'Authentication required. Please start or restore a guest session.',
    });
    return;
  }

  const auth = authenticateToken(token);
  if (!auth) {
    res.status(401).json({
      errorCode: 'GUEST_SESSION_EXPIRED',
      message: 'Guest session expired or revoked. All temporary guest data has been cleaned up.',
    });
    return;
  }

  req.guest = auth.guest;
  req.session = auth.session;
  next();
}

export function createGuestIdentity(userAgent: string): {
  guest: GuestAccount;
  session: GuestSession;
  token: string;
} {
  const now = Date.now();
  const expiresAt = computeGuestExpiration(now, appConfig.guestExpirationDays);
  const guestSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  const guestId = `gst_${crypto.randomBytes(8).toString('hex')}`;
  const sessionId = `ses_${crypto.randomBytes(10).toString('hex')}`;

  const guest: GuestAccount = {
    guestId,
    displayName: `Guest-${guestSuffix}`,
    createdAt: now,
    expiresAt,
    deviceProfileId: GALAXY_TAB_S7_PLUS.id,
  };

  const session: GuestSession = {
    sessionId,
    guestId,
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
    userAgent: userAgent.slice(0, 180) || 'Unknown Browser',
    revoked: false,
  };

  store.createGuest(guest, session);
  store.addActivity(guestId, {
    category: 'session',
    action: 'Guest session provisioned',
    detail: `Isolated Samsung Galaxy Tab S7+ workspace created for ${guest.displayName} (30-day lifetime).`,
    status: 'ok',
  });
  store.addLog(guestId, {
    level: 'INFO',
    source: 'auth',
    message: `Provisioned isolated guest account ${guestId} with session ${sessionId}; server-side expiry set to ${new Date(expiresAt).toISOString()}.`,
  });

  const token = signSessionToken({
    guestId,
    sessionId,
    expiresAt,
  });

  return { guest, session, token };
}
