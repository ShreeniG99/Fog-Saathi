import { setLang, useLang } from "../lib/i18n.ts";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M10 22h44M6 32h52M10 42h44" stroke="#3b4654" strokeWidth="4" strokeLinecap="round" />
      <circle cx="32" cy="32" r="10" fill="var(--amber)" />
      <circle cx="32" cy="32" r="4" fill="var(--bg)" />
    </svg>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <Logo />
      <span>
        Fog<b>Saathi</b>
      </span>
    </span>
  );
}

export function LangToggle() {
  const lang = useLang();
  return (
    <button
      className="chip-btn"
      onClick={() => setLang(lang === "en" ? "hi" : "en")}
      aria-label="Change voice language"
      title="Voice and alert language"
    >
      {lang === "en" ? "हिंदी" : "English"}
    </button>
  );
}
