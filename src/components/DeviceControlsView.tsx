import { useState } from 'react';
import {
  Cpu,
  Keyboard,
  Monitor,
  Navigation,
  Power,
  RotateCw,
  Send,
  ShieldAlert,
  Sun,
  Volume2,
} from 'lucide-react';
import type { InputMode, ScalingMode } from '../lib/types.ts';
import type { GuestRuntimePrefs } from '../hooks/useMoonStudio.ts';
import type { NavSectionId } from './Sidebar.tsx';

interface DeviceControlsViewProps {
  prefs: GuestRuntimePrefs;
  inputMode: InputMode;
  scalingMode: ScalingMode;
  runtimeAvailable: boolean;
  onChangeInputMode: (mode: InputMode) => void;
  onChangeScalingMode: (mode: ScalingMode) => void;
  onSendControl: (category: string, action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onCancelAllTouches: () => void;
  onNavigate: (nav: NavSectionId) => void;
}

export function DeviceControlsView({
  prefs,
  inputMode,
  scalingMode,
  runtimeAvailable,
  onChangeInputMode,
  onChangeScalingMode,
  onSendControl,
  onCancelAllTouches,
  onNavigate,
}: DeviceControlsViewProps) {
  const [keyboardInput, setKeyboardInput] = useState('');
  const [brightness, setBrightness] = useState(prefs.brightness);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyboardInput.trim()) return;
    await onSendControl('input', 'keyboard_text', { text: keyboardInput });
    setKeyboardInput('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F7FB] tracking-tight">Device Control Panel</h1>
          <p className="text-sm text-[#8B97AB] mt-1">
            Direct hardware, display, navigation, and input actions for Samsung Galaxy Tab S7+ (Android 13).
          </p>
        </div>
        <span className={`text-xs font-medium ${runtimeAvailable ? 'text-[#42D6A0]' : 'text-[#FF7B8C]'}`}>
          {runtimeAvailable ? 'ADB Bridge Ready' : 'Android Runtime Unavailable — Commands Audited'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* POWER */}
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Power className="w-4 h-4 text-[#2F8BFF]" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Power</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {[
              { label: 'Power On', action: 'power_on' },
              { label: 'Power Off', action: 'power_off' },
              { label: 'Restart', action: 'restart' },
              { label: 'Lock Screen', action: 'lock' },
              { label: 'Wake Screen', action: 'wake' },
            ].map((item) => (
              <button
                key={item.action}
                type="button"
                onClick={() => onSendControl('power', item.action)}
                className="py-2.5 px-3 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* NAVIGATION */}
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Navigation className="w-4 h-4 text-[#2F8BFF]" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Navigation</h2>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Back', action: 'back' },
              { label: 'Home', action: 'home' },
              { label: 'Recent Apps', action: 'recent_apps' },
            ].map((item) => (
              <button
                key={item.action}
                type="button"
                onClick={() => onSendControl('navigation', item.action)}
                className="py-3 px-3 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* DISPLAY */}
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-4 h-4 text-[#2F8BFF]" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Display</h2>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[#8B97AB] inline-flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-[#2F8BFF]" />
                  Brightness
                </span>
                <span className="font-mono tabular-nums text-[#F5F7FB]">{brightness}%</span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  aria-label="Display brightness"
                  type="range"
                  min={10}
                  max={100}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="flex-1 accent-[#2F8BFF]"
                />
                <button
                  type="button"
                  onClick={() => onSendControl('display', 'brightness', { brightness })}
                  className="px-3 py-1.5 rounded-lg bg-[#0D1424] border border-[#24314B] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB]"
                >
                  Apply
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#24314B]">
              <div className="flex items-center gap-2">
                <Volume2 className="w-3.5 h-3.5 text-[#8B97AB]" />
                <span className="text-xs text-[#8B97AB]">Volume</span>
                <button
                  type="button"
                  onClick={() => onSendControl('display', 'volume_down')}
                  className="px-2.5 py-1 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs text-[#F5F7FB]"
                >
                  Vol -
                </button>
                <button
                  type="button"
                  onClick={() => onSendControl('display', 'volume_up')}
                  className="px-2.5 py-1 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs text-[#F5F7FB]"
                >
                  Vol +
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onSendControl('display', 'rotate', {
                    rotation: ((prefs.rotation + 90) % 360) as 0 | 90 | 180 | 270,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#2F8BFF]" />
                <span>Rotation: {prefs.rotation}°</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#24314B]">
              <span className="text-xs text-[#8B97AB]">
                Resolution: <strong className="text-[#F5F7FB] font-mono">2800 × 1752</strong>
              </span>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1424] border border-[#24314B]">
                {(['fit', 'original', 'adaptive'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeScalingMode(mode)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                      scalingMode === mode
                        ? 'bg-[#2F8BFF] text-[#F5F7FB]'
                        : 'text-[#8B97AB] hover:text-[#F5F7FB]'
                    }`}
                  >
                    {mode === 'fit' ? 'Fit' : mode === 'original' ? 'Original' : 'Adaptive'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* INPUT */}
        <section className="rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[#2F8BFF]" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">Input</h2>
          </div>

          <form onSubmit={handleSendText} className="flex gap-2">
            <input
              type="text"
              value={keyboardInput}
              onChange={(e) => setKeyboardInput(e.target.value)}
              placeholder="Send keyboard text to Android..."
              aria-label="Keyboard text to send to Android"
              className="flex-1 rounded-xl border border-[#24314B] bg-[#0D1424] px-3.5 py-2 text-xs text-[#F5F7FB] placeholder:text-[#8B97AB]"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-xs font-medium text-[#F5F7FB] inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'mouse', label: 'Mouse Mode' },
                { id: 'touch', label: 'Touch Mode' },
                { id: 'multi_touch', label: 'Multi-Touch Mode' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeInputMode(m.id)}
                className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                  inputMode === m.id
                    ? 'border-[#2F8BFF] bg-[#2F8BFF]/20 text-[#F5F7FB]'
                    : 'border-[#24314B] bg-[#0D1424] text-[#8B97AB] hover:text-[#F5F7FB]'
                }`}
              >
                {m.label}
              </button>
            ))}

            <button
              type="button"
              onClick={onCancelAllTouches}
              className="px-3 py-2 rounded-xl border border-[#FF7B8C]/40 bg-[#FF7B8C]/15 hover:bg-[#FF7B8C]/25 text-xs font-medium text-[#FF7B8C] inline-flex items-center gap-1.5 ml-auto"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Cancel All Touches</span>
            </button>
          </div>
        </section>

        {/* SYSTEM */}
        <section className="lg:col-span-2 rounded-2xl border border-[#24314B] bg-[#121C30] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-4 h-4 text-[#2F8BFF]" />
            <h2 className="text-sm font-semibold text-[#F5F7FB]">System</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('my-device')}
              className="py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
            >
              Device Information
            </button>
            <button
              type="button"
              onClick={() => onSendControl('system', 'settings')}
              className="py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
            >
              Android Settings
            </button>
            <button
              type="button"
              onClick={() => onNavigate('system-logs')}
              className="py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
            >
              System Logs
            </button>
            <button
              type="button"
              onClick={() => onNavigate('performance-center')}
              className="py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#192742] text-xs font-medium text-[#F5F7FB] transition-colors"
            >
              Performance Monitor
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
