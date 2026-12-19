import { useRef, useState } from "react";

/** Press and hold to confirm, so a pocket tap cannot raise a help alert. */
export function HoldButton({
  onConfirm,
  ms = 1500,
  className = "",
  children,
}: {
  onConfirm: () => void;
  ms?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = () => {
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      if ("vibrate" in navigator) navigator.vibrate(80);
      onConfirm();
    }, ms);
  };
  const cancel = () => {
    setHolding(false);
    clearTimeout(timer.current);
  };
  return (
    <button
      className={`hold ${holding ? "holding" : ""} ${className}`}
      style={{ ["--hold-ms" as string]: `${ms}ms` }}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="hold-label">{children}</span>
    </button>
  );
}
