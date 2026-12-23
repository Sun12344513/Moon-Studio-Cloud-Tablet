import { Clock, KeyRound, ShieldCheck, Trash2, UserCircle } from 'lucide-react';
import { formatRemainingLifetime } from '../lib/guestPolicy.ts';
import type { GuestAccount, GuestSession, PerformanceMode, ScalingMode } from '../lib/types.ts';
import type { GuestRuntimePrefs } from '../hooks/useMoonStudio.ts';

interface AccountViewsProps {
  mode: 'guest-profile' | 'session-management' | 'settings';
  guest: GuestAccount;
  currentSession: GuestSession;
  sessions: GuestSession[];
  prefs: GuestRuntimePrefs;
  scalingMode: ScalingMode;
  showTouchReticle: boolean;
  onToggleTouchReticle: (next: boolean) => void;
  onChangeScalingMode: (mode: ScalingMode) => void;
  onChangePerformanceMode: (mode: PerformanceMode) => Promise<void>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onDeleteGuestAccount: () => Promise<void>;
}

export function AccountViews({
  mode,
  guest,
  currentSession,
  sessions,
  prefs,
  scalingMode,
  showTouchReticle,
  onToggleTouchReticle,
  onChangeScalingMode,
  onChangePerformanceMode,
  onRevokeSession,
  onDeleteGuestAccount,
}: AccountViewsProps) {
  const lifetime = formatRemainingLifetime(guest.expiresAt, guest.createdAt);

  if (mode === 'guest-profile') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Guest Profile</h1>
          <p className="text-sm text-[#8B97AB] mt-1">
            Server-managed 30-day temporary account identity with isolated cloud tablet storage.
          </p>
        </div>

        <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[#2F8BFF]/15 border border-[#2F8BFF]/30 flex items-center justify-center">
                <UserCircle className="w-6 h-6 text-[#2F8BFF]" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-[#F5F7FB]">{guest.displayName}</h2>
                <p className="text-xs font-mono text-[#8B97AB]">{guest.guestId}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDeleteGuestAccount}
              className="px-4 py-2 rounded-xl border border-[#FF7B8C]/40 bg-[#FF7B8C]/10 hover:bg-[#FF7B8C]/20 text-xs font-medium text-[#FF7B8C] inline-flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Erase Guest Account &amp; Data</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#24314B]">
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4">
              <p className="text-xs text-[#8B97AB]">Created At</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1 font-mono tabular-nums">
                {new Date(guest.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4">
              <p className="text-xs text-[#8B97AB]">Automatic Expiration</p>
              <p className="text-sm font-medium text-[#F5F7FB] mt-1 font-mono tabular-nums">
                {new Date(guest.expiresAt).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4">
              <p className="text-xs text-[#8B97AB]">Remaining Lifetime</p>
              <p className="text-sm font-medium text-[#42D6A0] mt-1 font-mono tabular-nums">
                {lifetime.label}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#8B97AB]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#2F8BFF]" />
                30-Day Server Expiration Window
              </span>
              <span className="font-mono tabular-nums">{lifetime.percentRemaining}% remaining</span>
            </div>
            <div className="h-2 rounded-full bg-[#070B14] border border-[#24314B] overflow-hidden">
              <div
                className="h-full bg-[#2F8BFF] transition-all"
                style={{ width: `${lifetime.percentRemaining}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'session-management') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Session Management</h1>
          <p className="text-sm text-[#8B97AB] mt-1">
            Isolated authentication tokens bound strictly to {guest.displayName}.
          </p>
        </div>

        <div className="rounded-2xl border border-[#24314B] bg-[#121C30] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#24314B] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#2F8BFF]" />
              <span>Sessions</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#8B97AB]">{sessions.length} total</span>
          </div>

          <div className="divide-y divide-[#24314B]">
            {sessions.map((s) => {
              const isCurrent = s.sessionId === currentSession.sessionId;
              return (
                <div
                  key={s.sessionId}
                  className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium text-[#F5F7FB]">{s.sessionId}</span>
                      {isCurrent && <span className="text-[#42D6A0] font-medium">Current Session</span>}
                      {s.revoked && <span className="text-[#FF7B8C] font-medium">Revoked</span>}
                    </div>
                    <p className="text-[#8B97AB] truncate max-w-xl">{s.userAgent}</p>
                    <p className="text-[#8B97AB] font-mono tabular-nums">
                      Created: {new Date(s.createdAt).toLocaleString()} · Expires:{' '}
                      {new Date(s.expiresAt).toLocaleDateString()}
                    </p>
                  </div>

                  {!s.revoked && (
                    <button
                      type="button"
                      onClick={() => onRevokeSession(s.sessionId)}
                      className="px-3 py-1.5 rounded-lg border border-[#FF7B8C]/40 bg-[#FF7B8C]/10 hover:bg-[#FF7B8C]/20 text-[#FF7B8C] font-medium transition-colors"
                    >
                      {isCurrent ? 'Sign Out & End Session' : 'Revoke'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Workspace Settings</h1>
        <p className="text-sm text-[#8B97AB] mt-1">
          Configure display scaling, touch reticle overlay, and default streaming bitrate profiles.
        </p>
      </div>

      <div className="rounded-2xl border border-[#24314B] bg-[#121C30] divide-y divide-[#24314B]">
        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F5F7FB]">Touch Coordinate Reticles</p>
            <p className="text-xs text-[#8B97AB] mt-0.5">
              Render live Android pixel coordinates while pressing or dragging on the tablet display.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showTouchReticle}
            onClick={() => onToggleTouchReticle(!showTouchReticle)}
            className={`px-4 py-2 rounded-xl text-xs font-medium border transition-colors ${
              showTouchReticle
                ? 'border-[#2F8BFF] bg-[#2F8BFF] text-[#F5F7FB]'
                : 'border-[#24314B] bg-[#0D1424] text-[#8B97AB]'
            }`}
          >
            {showTouchReticle ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F5F7FB]">Default Viewport Scaling</p>
            <p className="text-xs text-[#8B97AB] mt-0.5">
              Always maintains exact 16:10 Samsung Galaxy Tab S7+ proportions.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1424] border border-[#24314B]">
            {(['fit', 'original', 'adaptive'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeScalingMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                  scalingMode === m
                    ? 'bg-[#2F8BFF] text-[#F5F7FB]'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F5F7FB]">Default Streaming Profile</p>
            <p className="text-xs text-[#8B97AB] mt-0.5">
              Saved persistently in your isolated server guest profile.
            </p>
          </div>
          <select
            aria-label="Default streaming performance mode"
            value={prefs.performanceMode}
            onChange={(e) => onChangePerformanceMode(e.target.value as PerformanceMode)}
            className="rounded-xl border border-[#24314B] bg-[#0D1424] px-3.5 py-2 text-xs text-[#F5F7FB]"
          >
            <option value="balanced">Balanced</option>
            <option value="smooth">Smooth</option>
            <option value="low_bandwidth">Low Bandwidth</option>
            <option value="high_quality">High Quality</option>
          </select>
        </div>

        <div className="p-5 flex items-center gap-3 text-xs text-[#8B97AB]">
          <ShieldCheck className="w-4 h-4 text-[#42D6A0] shrink-0" />
          <span>
            Permanent account login and registration are currently disabled in Temporary Mode. Guest workspaces expire automatically after 30 days on the server.
          </span>
        </div>
      </div>
    </div>
  );
}
