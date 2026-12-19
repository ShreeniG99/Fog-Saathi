import { useSyncExternalStore } from "react";

// Keeps the screen on during the ride. Browsers drop the lock whenever the page is hidden,
// so it is requested again each time the page becomes visible.
let sentinel: WakeLockSentinel | null = null;
let wanted = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const wakeLockSupported = typeof navigator !== "undefined" && "wakeLock" in navigator;

async function acquire() {
  if (!wakeLockSupported || sentinel || document.visibilityState !== "visible") return !!sentinel;
  try {
    const s = await navigator.wakeLock.request("screen");
    sentinel = s;
    s.addEventListener("release", () => {
      if (sentinel === s) sentinel = null;
      notify();
    });
    notify();
    return true;
  } catch {
    return false;
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (wanted && document.visibilityState === "visible") void acquire();
  });
}

export function keepAwake() {
  wanted = true;
  return acquire();
}

export function releaseAwake() {
  wanted = false;
  void sentinel?.release();
  sentinel = null;
  notify();
}

export function useAwake() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => !!sentinel,
  );
}
