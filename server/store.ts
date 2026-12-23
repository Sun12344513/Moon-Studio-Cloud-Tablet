import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ActivityEvent,
  GuestAccount,
  GuestSession,
  PerformanceMode,
  SystemLogEntry,
  UploadedFileRecord,
} from '../src/lib/types.ts';
import { isGuestExpired } from '../src/lib/guestPolicy.ts';
import { appConfig } from './config.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'moonstudio-store.json');

export interface GuestRuntimePrefs {
  performanceMode: PerformanceMode;
  brightness: number;
  volume: number;
  rotation: 0 | 90 | 180 | 270;
  clipboardText: string;
}

interface PersistedSchema {
  guests: Record<string, GuestAccount>;
  sessions: Record<string, GuestSession>;
  files: Record<string, UploadedFileRecord[]>;
  activities: Record<string, ActivityEvent[]>;
  logs: Record<string, SystemLogEntry[]>;
  prefs: Record<string, GuestRuntimePrefs>;
}

const DEFAULT_PREFS: GuestRuntimePrefs = {
  performanceMode: appConfig.streamingDefaultQuality,
  brightness: 80,
  volume: 65,
  rotation: 0,
  clipboardText: '',
};

export class PersistentStore {
  private data: PersistedSchema;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    this.data = this.load();
    this.purgeExpiredGuests();
    this.cleanupTimer = setInterval(() => {
      this.purgeExpiredGuests();
    }, 60_000);
    this.cleanupTimer.unref();
  }

  private load(): PersistedSchema {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedSchema>;
        return {
          guests: parsed.guests ?? {},
          sessions: parsed.sessions ?? {},
          files: parsed.files ?? {},
          activities: parsed.activities ?? {},
          logs: parsed.logs ?? {},
          prefs: parsed.prefs ?? {},
        };
      }
    } catch {
      // Corrupted store fallback to clean empty state
    }
    return {
      guests: {},
      sessions: {},
      files: {},
      activities: {},
      logs: {},
      prefs: {},
    };
  }

  private save(): void {
    const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  }

  purgeExpiredGuests(nowMs = Date.now()): number {
    let removedCount = 0;
    for (const [guestId, guest] of Object.entries(this.data.guests)) {
      if (isGuestExpired(guest.expiresAt, nowMs)) {
        this.deleteGuestInternal(guestId);
        removedCount += 1;
      }
    }

    for (const [sessionId, session] of Object.entries(this.data.sessions)) {
      if (isGuestExpired(session.expiresAt, nowMs) || !this.data.guests[session.guestId]) {
        delete this.data.sessions[sessionId];
      }
    }

    if (removedCount > 0) {
      this.save();
    }
    return removedCount;
  }

  private deleteGuestInternal(guestId: string): void {
    delete this.data.guests[guestId];
    delete this.data.files[guestId];
    delete this.data.activities[guestId];
    delete this.data.logs[guestId];
    delete this.data.prefs[guestId];

    for (const [sessionId, session] of Object.entries(this.data.sessions)) {
      if (session.guestId === guestId) {
        delete this.data.sessions[sessionId];
      }
    }

    const guestUploadDir = path.resolve(UPLOADS_DIR, guestId);
    if (guestUploadDir.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(guestUploadDir)) {
      fs.rmSync(guestUploadDir, { recursive: true, force: true });
    }
  }

  createGuest(guest: GuestAccount, session: GuestSession): void {
    this.purgeExpiredGuests();
    this.data.guests[guest.guestId] = guest;
    this.data.sessions[session.sessionId] = session;
    this.data.files[guest.guestId] = [];
    this.data.activities[guest.guestId] = [];
    this.data.logs[guest.guestId] = [];
    this.data.prefs[guest.guestId] = { ...DEFAULT_PREFS };
    this.save();
  }

  getGuest(guestId: string): GuestAccount | null {
    const guest = this.data.guests[guestId];
    if (!guest) return null;
    if (isGuestExpired(guest.expiresAt)) {
      this.deleteGuestInternal(guestId);
      this.save();
      return null;
    }
    return guest;
  }

  deleteGuest(guestId: string): boolean {
    if (!this.data.guests[guestId]) return false;
    this.deleteGuestInternal(guestId);
    this.save();
    return true;
  }

  getSession(sessionId: string): GuestSession | null {
    const session = this.data.sessions[sessionId];
    if (!session) return null;
    if (session.revoked || isGuestExpired(session.expiresAt)) {
      return null;
    }
    const guest = this.getGuest(session.guestId);
    if (!guest) return null;
    return session;
  }

  listSessionsForGuest(guestId: string): GuestSession[] {
    this.purgeExpiredGuests();
    return Object.values(this.data.sessions)
      .filter((s) => s.guestId === guestId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  createSession(session: GuestSession): void {
    this.data.sessions[session.sessionId] = session;
    this.save();
  }

  touchSession(sessionId: string): void {
    const session = this.data.sessions[sessionId];
    if (session && !session.revoked) {
      session.lastActiveAt = Date.now();
      this.save();
    }
  }

  revokeSession(guestId: string, sessionId: string): boolean {
    const session = this.data.sessions[sessionId];
    if (!session || session.guestId !== guestId) return false;
    session.revoked = true;
    this.save();
    return true;
  }

  getActiveSessionCount(): number {
    const now = Date.now();
    return Object.values(this.data.sessions).filter(
      (s) => !s.revoked && !isGuestExpired(s.expiresAt, now)
    ).length;
  }

  getPrefs(guestId: string): GuestRuntimePrefs {
    return this.data.prefs[guestId] ?? { ...DEFAULT_PREFS };
  }

  updatePrefs(guestId: string, patch: Partial<GuestRuntimePrefs>): GuestRuntimePrefs {
    const next = { ...this.getPrefs(guestId), ...patch };
    this.data.prefs[guestId] = next;
    this.save();
    return next;
  }

  listFiles(guestId: string): UploadedFileRecord[] {
    return (this.data.files[guestId] ?? []).slice().sort((a, b) => b.uploadedAt - a.uploadedAt);
  }

  addFile(guestId: string, record: UploadedFileRecord): void {
    if (!this.data.files[guestId]) this.data.files[guestId] = [];
    this.data.files[guestId].push(record);
    this.save();
  }

  getFile(guestId: string, fileId: string): UploadedFileRecord | null {
    return (this.data.files[guestId] ?? []).find((f) => f.fileId === fileId) ?? null;
  }

  updateFile(guestId: string, fileId: string, patch: Partial<UploadedFileRecord>): UploadedFileRecord | null {
    const list = this.data.files[guestId] ?? [];
    const target = list.find((f) => f.fileId === fileId);
    if (!target) return null;
    Object.assign(target, patch);
    this.save();
    return target;
  }

  deleteFile(guestId: string, fileId: string): boolean {
    const list = this.data.files[guestId] ?? [];
    const next = list.filter((f) => f.fileId !== fileId);
    if (next.length === list.length) return false;
    this.data.files[guestId] = next;
    this.save();
    return true;
  }

  listActivities(guestId: string): ActivityEvent[] {
    return (this.data.activities[guestId] ?? []).slice().sort((a, b) => b.timestamp - a.timestamp);
  }

  addActivity(guestId: string, event: Omit<ActivityEvent, 'id' | 'timestamp'>): ActivityEvent {
    const entry: ActivityEvent = {
      id: `act_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: Date.now(),
      ...event,
    };
    if (!this.data.activities[guestId]) this.data.activities[guestId] = [];
    this.data.activities[guestId].push(entry);
    if (this.data.activities[guestId].length > 100) {
      this.data.activities[guestId] = this.data.activities[guestId].slice(-100);
    }
    this.save();
    return entry;
  }

  listLogs(guestId: string): SystemLogEntry[] {
    return (this.data.logs[guestId] ?? []).slice().sort((a, b) => b.timestamp - a.timestamp);
  }

  addLog(guestId: string, entry: Omit<SystemLogEntry, 'id' | 'timestamp'>): SystemLogEntry {
    const item: SystemLogEntry = {
      id: `log_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: Date.now(),
      ...entry,
    };
    if (!this.data.logs[guestId]) this.data.logs[guestId] = [];
    this.data.logs[guestId].push(item);
    if (this.data.logs[guestId].length > 250) {
      this.data.logs[guestId] = this.data.logs[guestId].slice(-250);
    }
    this.save();
    return item;
  }
}

export const store = new PersistentStore();
