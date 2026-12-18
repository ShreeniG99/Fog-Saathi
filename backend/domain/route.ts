import type { LatLng, Fix } from "../../shared/contract.ts";
import { check } from "./errors.ts";
const M = 111195;
export function validateRoute(input: unknown): LatLng[] | undefined {
  if (input == null) return;
  check(
    Array.isArray(input) &&
      input.length >= 2 &&
      input.length <= 2000 &&
      input.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          Number.isFinite(p[0]) &&
          Number.isFinite(p[1]) &&
          Math.abs(p[0]) <= 85 &&
          Math.abs(p[1]) <= 180,
      ),
    400,
    "Use one GPX track with 2 to 2,000 points.",
  );
  return input as LatLng[];
}
// Project a fix onto a supplied track. An ambiguous crossing or a coarse GPX gap is not evidence of separation.
export function along(
  route: LatLng[] | undefined,
  fix: Fix,
  evidence?: { nearest?: number; confidence?: number },
): number | undefined {
  if (!route || fix.accuracy > 35) return;
  const near: { gap: number; progress: number }[] = [];
  let total = 0,
    nearest = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [a, b] = route[i - 1],
      [c, d] = route[i];
    const mx = M * Math.cos(((a + c) * Math.PI) / 360);
    const x = (d - b) * mx,
      y = (c - a) * M,
      length = Math.hypot(x, y);
    if (!length) continue;
    if (length > 500) return;
    const px = (fix.longitude - b) * mx,
      py = (fix.latitude - a) * M;
    const portion = Math.max(
      0,
      Math.min(1, (px * x + py * y) / (length * length)),
    );
    const gap = Math.hypot(px - portion * x, py - portion * y);
    nearest = Math.min(nearest, gap);
    if (gap <= Math.max(25, fix.accuracy))
      near.push({ gap, progress: total + portion * length });
    total += length;
  }
  if (evidence && Number.isFinite(nearest)) evidence.nearest = nearest;
  near.sort((a, b) => a.gap - b.gap);
  const ambiguous =
    !near.length || near.some((p) => Math.abs(p.progress - near[0].progress) > 100);
  if (evidence) {
    evidence.confidence = ambiguous
      ? 0
      : Math.max(
          0,
          Math.min(1, 1 - near[0].gap / Math.max(25, fix.accuracy)),
        );
  }
  if (ambiguous) return;
  return near[0].progress;
}
