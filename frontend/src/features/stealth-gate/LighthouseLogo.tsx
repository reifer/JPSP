import { useState } from 'react';

export function LighthouseLogo() {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-900 text-white">
        <svg
          viewBox="0 0 64 64"
          className="h-10 w-10"
          fill="none"
          aria-hidden="true"
        >
          <path d="M32 12L36 20H28L32 12Z" fill="#F8FAFC" />
          <rect x="27" y="20" width="10" height="6" rx="1" fill="#E2E8F0" />
          <path d="M26 26H38L41 50H23L26 26Z" fill="#F8FAFC" />
          <path d="M18 50H46" stroke="#F8FAFC" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src="/lighthouse-logo.svg"
      alt="Lighthouse"
      onError={() => setImgError(true)}
      className="mx-auto h-16 w-16 object-contain"
    />
  );
}
