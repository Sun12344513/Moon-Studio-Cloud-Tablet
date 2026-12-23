import { useState } from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  compact?: boolean;
}

export function BrandMark({ size = 'md', compact = false }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const iconSizes = {
    sm: 'w-7 h-7',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
  };

  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <div
        className={`${iconSizes[size]} rounded-lg overflow-hidden border border-[#24314B] bg-[#0D1424] flex items-center justify-center shrink-0 shadow-sm`}
      >
        {!imgFailed ? (
          <img
            src="https://moonstudio.us.ci/logo.jpg"
            alt="Moon Studio logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className="w-5 h-5"
            aria-hidden="true"
          >
            <rect x="4" y="6" width="24" height="20" rx="4" stroke="#2F8BFF" strokeWidth="2" />
            <path
              d="M19.5 11.5A5.5 5.5 0 1 0 21.5 20a4.5 4.5 0 0 1-2-8.5Z"
              fill="#F5F7FB"
            />
          </svg>
        )}
      </div>

      {!compact && (
        <span className={`${textSizes[size]} font-semibold tracking-tight leading-none whitespace-nowrap shrink-0`}>
          <span className="text-[#F5F7FB]">Moon</span>{' '}
          <span className="text-[#2F8BFF]">Studio</span>
        </span>
      )}
    </div>
  );
}
