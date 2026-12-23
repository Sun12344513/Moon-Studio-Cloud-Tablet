import { AlertTriangle, Monitor, Tablet } from 'lucide-react';
import { BrandMark } from './BrandMark.tsx';

interface MobileAccessGateProps {
  onContinue: () => void;
  onReturn: () => void;
}

export function MobileAccessGate({ onContinue, onReturn }: MobileAccessGateProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#070B14] flex flex-col justify-between p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-access-title"
    >
      <div className="flex items-center justify-between">
        <BrandMark size="md" />
      </div>

      <div className="my-auto py-8 max-w-md mx-auto w-full">
        <div className="rounded-2xl border border-[#24314B] bg-[#121C30] p-6 shadow-2xl shadow-black/50">
          <div className="w-11 h-11 rounded-xl bg-[#2F8BFF]/15 border border-[#2F8BFF]/30 flex items-center justify-center mb-5">
            <AlertTriangle className="w-5 h-5 text-[#63A5FF]" />
          </div>

          <h1 id="mobile-access-title" className="text-xl font-semibold text-[#F5F7FB] tracking-tight">
            Mobile Access Restricted
          </h1>
          <p className="mt-3 text-sm text-[#8B97AB] leading-relaxed">
            Moon Studio Cloud Android is designed for tablets and desktop devices. The mobile experience may have
            limited functionality or display incorrectly.
          </p>

          <div className="mt-5 pt-4 border-t border-[#24314B] flex items-center gap-4 text-xs text-[#8B97AB]">
            <span className="inline-flex items-center gap-1.5">
              <Tablet className="w-3.5 h-3.5 text-[#2F8BFF]" />
              Tablets supported
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-[#2F8BFF]" />
              Desktop &amp; Laptop optimal
            </span>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onContinue}
              className="w-full py-2.5 px-4 rounded-xl bg-[#2F8BFF] hover:bg-[#63A5FF] text-[#F5F7FB] text-sm font-medium transition-colors whitespace-nowrap"
            >
              Continue Anyway
            </button>
            <button
              type="button"
              onClick={onReturn}
              className="w-full py-2.5 px-4 rounded-xl border border-[#24314B] bg-[#0D1424] hover:bg-[#121C30] text-[#F5F7FB] text-sm font-medium transition-colors whitespace-nowrap"
            >
              Return
            </button>
          </div>
        </div>
      </div>

      <p className="text-xs text-[#8B97AB] text-center">
        Samsung Galaxy Tab S7+ · Android 13 Cloud Workspace
      </p>
    </div>
  );
}
