// Simple line icons, 24px grid, drawn with the current text colour.
const paths = {
  break: ["M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z", "M16 11h1.5a2.5 2.5 0 0 1 0 5H16", "M8 3v3", "M12 3v3"],
  fuel: ["M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16", "M3 21h12", "M4 10h10", "M14 8l3 3v6a1.5 1.5 0 0 0 3 0V9l-3-3"],
  play: ["M7 5l12 7-12 7V5Z"],
  alert: ["M12 3 2 20h20L12 3Z", "M12 10v4", "M12 17h.01"],
  share: ["M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7", "M12 3v12", "M7 8l5-5 5 5"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  qr: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h3v3h-3z", "M18 18h3v3h-3z"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  check: ["M5 12l5 5L20 7"],
  volume: ["M4 9h4l5-4v14l-5-4H4V9Z", "M17 9a4 4 0 0 1 0 6", "M19.5 6.5a8 8 0 0 1 0 11"],
  plug: ["M9 2v6", "M15 2v6", "M6 8h12v4a6 6 0 0 1-12 0V8Z", "M12 18v4"],
  pin: ["M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11Z", "M12 10h.01"],
  phone: ["M7 2h10v20H7z", "M11 18h2"],
  target: ["M12 2v4", "M12 18v4", "M2 12h4", "M18 12h4", "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"],
  arrow: ["M5 12h14", "M13 6l6 6-6 6"],
  chat: ["M21 12a9 9 0 0 1-13.5 7.8L3 21l1.3-4.4A9 9 0 1 1 21 12Z"],
  users: ["M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M2 21a7 7 0 0 1 14 0", "M16 3.5a4 4 0 0 1 0 7", "M22 21a7 7 0 0 0-4-6.3"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  help: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M5.6 5.6l3.6 3.6", "M14.8 14.8l3.6 3.6", "M18.4 5.6l-3.6 3.6", "M9.2 14.8l-3.6 3.6"],
  car: ["M5 17h14", "M3 17v-4l2-5h14l2 5v4", "M7 17v2", "M17 17v2", "M3 13h18", "M7.5 15h.01", "M16.5 15h.01"],
  globe: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M3 12h18", "M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"],
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
