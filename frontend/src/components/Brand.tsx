
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--neon)" />
      <path d="M8 12h16M6 16h20M8 20h16" stroke="#0a0a0a" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
      <circle cx="16" cy="16" r="5" fill="#0a0a0a" />
      <circle cx="16" cy="16" r="2" fill="var(--neon)" />
    </svg>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <Logo />
      <span className="wordmark">
        Fog<b>Saathi</b>
      </span>
    </span>
  );
}
