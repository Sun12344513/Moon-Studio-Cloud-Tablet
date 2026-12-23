import { useState } from 'react';
import {
  ArrowRight,
  Clock,
  Lock,
  ShieldCheck,
  Tablet,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';
import { GALAXY_TAB_S7_PLUS } from '../lib/touchEngine.ts';

type AuthTab = 'guest' | 'login' | 'register';

interface AuthPortalProps {
  onCreateGuest: () => Promise<void>;
  loading: boolean;
  errorMessage: string | null;
}

export function AuthPortal({ onCreateGuest, loading, errorMessage }: AuthPortalProps) {
  const [activeTab, setActiveTab] = useState<AuthTab>('guest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [comingSoonNotice, setComingSoonNotice] = useState<string | null>(null);

  const handleDisabledAuthSubmit = async (mode: 'login' | 'register') => {
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { message?: string };
      setComingSoonNotice(
        data.message ??
          `${mode === 'login' ? 'Sign in' : 'Registration'} is temporarily disabled while accounts are in preview. Use Guest Access below.`
      );
    } catch {
      setComingSoonNotice(
        `${mode === 'login' ? 'Sign in' : 'Registration'} is coming soon. Please launch with Guest Access.`
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-[#F5F7FB] flex flex-col">
      <header className="border-b border-[#24314B] bg-[#0D1424]/80 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <BrandMark size="md" />
          <nav className="hidden md:flex items-center gap-6 text-sm text-[#8B97AB]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('guest');
                setComingSoonNotice(null);
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'guest' ? 'text-[#F5F7FB] font-medium' : 'hover:text-[#F5F7FB]'
              }`}
            >
              Guest Access
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setComingSoonNotice(null);
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'login' ? 'text-[#F5F7FB] font-medium' : 'hover:text-[#F5F7FB]'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setComingSoonNotice(null);
              }}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'register' ? 'text-[#F5F7FB] font-medium' : 'hover:text-[#F5F7FB]'
              }`}
            >
              Register
            </button>
          </nav>
          <button
            type="button"
            onClick={onCreateGuest}
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-[#2F8BFF] hover:bg-[#63A5FF] disabled:opacity-60 text-sm font-medium text-[#F5F7FB] transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? 'Provisioning...' : 'Launch Guest Session'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-[#63A5FF] tracking-wide">
              Cloud Tablet Platform · Android 13 Environment
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[#F5F7FB] leading-tight [text-wrap:balance]">
              Remote Android tablet control engineered for precision.
            </h1>
            <p className="text-base text-[#8B97AB] leading-relaxed max-w-xl">
              Connect directly to a dedicated cloud tablet workspace with real-time WebRTC video transport,
              multi-touch coordinate mapping, isolated file transfer, and server-enforced session security.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium text-[#F5F7FB]">
                <Tablet className="w-4 h-4 text-[#2F8BFF]" />
                <span>{GALAXY_TAB_S7_PLUS.model}</span>
              </div>
              <p className="text-xs text-[#8B97AB]">
                Android {GALAXY_TAB_S7_PLUS.androidVersion} · {GALAXY_TAB_S7_PLUS.aspectRatioLabel}
              </p>
            </div>

            <div className="rounded-xl border border-[#24314B] bg-[#0D1424] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium text-[#F5F7FB]">
                <ShieldCheck className="w-4 h-4 text-[#42D6A0]" />
                <span>Isolated Guest Sandboxes</span>
              </div>
              <p className="text-xs text-[#8B97AB]">
                30-day backend session expiration with per-guest file and telemetry isolation.
              </p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6">
          <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-6 sm:p-8 shadow-2xl shadow-black/40">
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0D1424] border border-[#24314B] mb-6"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'guest'}
                onClick={() => {
                  setActiveTab('guest');
                  setComingSoonNotice(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'guest'
                    ? 'bg-[#2F8BFF] text-[#F5F7FB] shadow-sm'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                Guest Access
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'login'}
                onClick={() => {
                  setActiveTab('login');
                  setComingSoonNotice(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'login'
                    ? 'bg-[#1B2A47] text-[#F5F7FB]'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'register'}
                onClick={() => {
                  setActiveTab('register');
                  setComingSoonNotice(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'register'
                    ? 'bg-[#1B2A47] text-[#F5F7FB]'
                    : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                Register
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-[#FF7B8C]/40 bg-[#FF7B8C]/10 px-4 py-3 text-xs text-[#FF7B8C]"
              >
                {errorMessage}
              </div>
            )}

            {activeTab === 'guest' && (
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold text-[#F5F7FB]">Instant Guest Access</h2>
                  <p className="text-sm text-[#8B97AB] leading-relaxed">
                    Generate a unique guest identity and isolated Samsung Galaxy Tab S7+ (Android 13) workspace.
                  </p>
                </div>

                <div className="rounded-xl border border-[#24314B] bg-[#0D1424] divide-y divide-[#24314B] text-xs">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#8B97AB] inline-flex items-center gap-2">
                      <UserCheck className="w-3.5 h-3.5 text-[#2F8BFF]" />
                      Account Identity
                    </span>
                    <span className="text-[#F5F7FB] font-medium">Auto-generated unique Guest ID</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#8B97AB] inline-flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-[#2F8BFF]" />
                      Lifetime &amp; Cleanup
                    </span>
                    <span className="text-[#F5F7FB] font-medium tabular-nums">30 days · Server-enforced</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#8B97AB] inline-flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-[#42D6A0]" />
                      Workspace Isolation
                    </span>
                    <span className="text-[#F5F7FB] font-medium">Strict per-guest token &amp; disk root</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onCreateGuest}
                  disabled={loading}
                  className="w-full py-3 px-5 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] disabled:opacity-60 text-[#F5F7FB] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#2F8BFF]/20"
                >
                  <span>{loading ? 'Creating Guest Workspace...' : 'Continue as Guest'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeTab === 'login' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[#2F8BFF]/30 bg-[#2F8BFF]/10 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold text-[#F5F7FB]">Account Login — Coming Soon</h2>
                    <span className="text-xs font-medium text-[#63A5FF]">Temporary Mode</span>
                  </div>
                  <p className="text-xs text-[#8B97AB] leading-relaxed">
                    Permanent account sign-in is currently disabled while Moon Studio operates in Guest Access mode.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleDisabledAuthSubmit('login');
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-[#8B97AB] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled
                      placeholder="name@company.com"
                      className="w-full rounded-xl border border-[#24314B] bg-[#0D1424]/70 px-3.5 py-2.5 text-sm text-[#8B97AB] opacity-60 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label htmlFor="login-password" className="block text-xs font-medium text-[#8B97AB] mb-1.5">
                      Password
                    </label>
                    <input
                      id="login-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled
                      placeholder="Unavailable during Temporary Mode"
                      className="w-full rounded-xl border border-[#24314B] bg-[#0D1424]/70 px-3.5 py-2.5 text-sm text-[#8B97AB] opacity-60 cursor-not-allowed"
                    />
                  </div>

                  {comingSoonNotice && (
                    <p className="text-xs text-[#63A5FF]" role="status">
                      {comingSoonNotice}
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="submit"
                      className="flex-1 py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#16233B] text-[#8B97AB] text-sm font-medium transition-colors"
                    >
                      Sign In (Coming Soon)
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('guest')}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-sm font-medium transition-colors"
                    >
                      Use Guest Access
                    </button>
                  </div>
                </form>
              </div>
            )}

            {activeTab === 'register' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[#2F8BFF]/30 bg-[#2F8BFF]/10 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold text-[#F5F7FB] inline-flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#63A5FF]" />
                      Account Registration — Coming Soon
                    </h2>
                    <span className="text-xs font-medium text-[#63A5FF]">Temporary Mode</span>
                  </div>
                  <p className="text-xs text-[#8B97AB] leading-relaxed">
                    New permanent registrations are paused. Guest Access creates an immediate 30-day workspace
                    backed by server-side session storage.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleDisabledAuthSubmit('register');
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-medium text-[#8B97AB] mb-1.5">
                      Work or Personal Email
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled
                      placeholder="Registration opening soon"
                      className="w-full rounded-xl border border-[#24314B] bg-[#0D1424]/70 px-3.5 py-2.5 text-sm text-[#8B97AB] opacity-60 cursor-not-allowed"
                    />
                  </div>

                  {comingSoonNotice && (
                    <p className="text-xs text-[#63A5FF]" role="status">
                      {comingSoonNotice}
                    </p>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="submit"
                      className="flex-1 py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#16233B] text-[#8B97AB] text-sm font-medium transition-colors"
                    >
                      Create Account (Coming Soon)
                    </button>
                    <button
                      type="button"
                      onClick={onCreateGuest}
                      disabled={loading}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-sm font-medium transition-colors"
                    >
                      Continue as Guest
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
