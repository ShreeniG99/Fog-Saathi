import {
  FRESH_MS,
  MOVING_SPEED_KPH,
  STOPPED_AHEAD_MS,
  STOPPED_AHEAD_RANGE_M,
  type Alert,
  type AlertType,
  type Fix,
  type SnapshotRider,
} from "../../../shared/contract.ts";
import { bearing, distance, headingGap } from "../../../shared/distance.ts";

export type RiderView = "moving" | "traffic" | "stopped" | "paused" | "lost" | "stale" | "waiting";

/** One status per rider for the convoy strip, from most to least serious. */
export function riderView(r: SnapshotRider, now: number): RiderView {
  if (!r.sharing) return "waiting";
  if (r.signalLost || r.connection === "OFFLINE") return "lost";
  if (r.pause) return "paused";
  // A stop at a fuel station or restaurant is treated as a planned pause.
  if (r.venue && r.motion === "STOPPED") return "paused";
  if (!r.fix || now - r.fix.timestamp > FRESH_MS || r.connection === "STALE") return "stale";
  if (r.motion === "STOPPED") return "stopped";
  if (r.traffic === "JAMMED" || r.traffic === "SLOW") return "traffic";
  if (r.motion === "MOVING") return "moving";
  return "stale";
}

export type ConvoyRow = { rider: SnapshotRider; gapToNextM?: number };

/**
 * Orders the group front to back. With a shared route the server's road progress is used.
 * Without one, positions are projected onto the group's direction of travel (straight-line
 * gaps, marked approximate). Riders without a position go last.
 */
export function orderConvoy(riders: SnapshotRider[], now: number) {
  const placed = riders.filter((r) => r.fix && now - r.fix.timestamp <= 5 * 60_000);
  const unplaced = riders.filter((r) => !placed.includes(r));
  const byRoad = placed.filter((r) => r.progress !== undefined);

  let ordered: { rider: SnapshotRider; along: number }[];
  let approximate = false;
  if (byRoad.length >= 2 && byRoad.length === placed.length) {
    ordered = byRoad.map((r) => ({ rider: r, along: r.progress! }));
  } else if (placed.length >= 2) {
    approximate = true;
    const lat0 = placed.reduce((s, r) => s + r.fix!.latitude, 0) / placed.length;
    const lon0 = placed.reduce((s, r) => s + r.fix!.longitude, 0) / placed.length;
    const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
    const ky = 110_540;
    const pts = placed.map((r) => ({
      r,
      x: (r.fix!.longitude - lon0) * kx,
      y: (r.fix!.latitude - lat0) * ky,
    }));
    // Direction of travel: mean heading of moving riders, else the main axis of the group.
    const headings = placed
      .filter((r) => r.motion === "MOVING" && r.fix!.heading !== null)
      .map((r) => (r.fix!.heading! * Math.PI) / 180);
    let ux: number, uy: number;
    if (headings.length) {
      ux = headings.reduce((s, h) => s + Math.sin(h), 0);
      uy = headings.reduce((s, h) => s + Math.cos(h), 0);
    } else {
      const sxx = pts.reduce((s, p) => s + p.x * p.x, 0);
      const syy = pts.reduce((s, p) => s + p.y * p.y, 0);
      const sxy = pts.reduce((s, p) => s + p.x * p.y, 0);
      const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      ux = Math.cos(angle);
      uy = Math.sin(angle);
      if (uy < 0) {
        ux = -ux;
        uy = -uy;
      }
    }
    const len = Math.hypot(ux, uy) || 1;
    ordered = pts.map((p) => ({ rider: p.r, along: (p.x * ux + p.y * uy) / len }));
  } else {
    ordered = placed.map((r) => ({ rider: r, along: 0 }));
  }

  ordered.sort((a, b) => b.along - a.along);
  const rows: ConvoyRow[] = ordered.map((o, i) => ({
    rider: o.rider,
    gapToNextM: i + 1 < ordered.length ? o.along - ordered[i + 1].along : undefined,
  }));
  const spreadM = ordered.length > 1 ? ordered[0].along - ordered[ordered.length - 1].along : undefined;
  return {
    rows: [...rows, ...unplaced.map((r): ConvoyRow => ({ rider: r }))],
    approximate,
    spreadM,
  };
}

export type StoppedAhead = { rider: SnapshotRider; metres: number; key: string };

/**
 * The main feature, worked out on each phone: a member has been stopped for 10 s+,
 * this phone is moving, and the stopped member is within 1 km ahead of it.
 * "Ahead" uses road progress when both are matched to the route, else the direction
 * of travel (within 50°), else a shrinking distance between two checks.
 */
export function findStoppedAhead(opts: {
  riders: SnapshotRider[];
  meId: string;
  myFix?: Fix & { course?: number };
  serverNow: number;
  lastDistances: Map<string, number>;
}): StoppedAhead[] {
  const { riders, meId, serverNow, lastDistances } = opts;
  const me = riders.find((r) => r.participantId === meId);
  if (!me || me.pause) return [];
  const fix =
    opts.myFix && (!me.fix || opts.myFix.timestamp >= me.fix.timestamp) ? opts.myFix : me.fix;
  if (!fix || serverNow - fix.timestamp > FRESH_MS) return [];
  const mySpeed = fix.speed !== null ? fix.speed * 3.6 : me.speedKph;
  const moving = (mySpeed ?? 0) >= MOVING_SPEED_KPH || (mySpeed === undefined && me.motion === "MOVING");
  if (!moving) return [];
  const course = opts.myFix?.course ?? fix.heading ?? undefined;

  const out: StoppedAhead[] = [];
  for (const r of riders) {
    if (r.participantId === meId) continue;
    if (!r.sharing || r.signalLost || r.pause || r.venue || !r.fix || r.motion !== "STOPPED") continue;
    if (serverNow - r.fix.timestamp > FRESH_MS) continue;
    if (r.stoppedSince === undefined || serverNow - r.stoppedSince < STOPPED_AHEAD_MS) continue;
    const d = distance(fix, r.fix);
    if (d > STOPPED_AHEAD_RANGE_M) continue;
    const prev = lastDistances.get(r.participantId);
    lastDistances.set(r.participantId, d);
    let ahead: boolean;
    if (me.progress !== undefined && r.progress !== undefined) ahead = r.progress > me.progress;
    else if (course !== undefined && course !== null) ahead = headingGap(bearing(fix, r.fix), course) <= 50;
    else ahead = prev !== undefined && prev - d > 10;
    if (ahead) out.push({ rider: r, metres: d, key: `${r.participantId}:${r.stoppedSince}` });
  }
  return out.sort((a, b) => a.metres - b.metres);
}

/** Alerts that ask the affected rider to confirm they are OK. */
export const CHECK_IN_TYPES: AlertType[] = [
  "UNEXPECTED_STOP",
  "SIGNAL_LOST",
  "POSSIBLE_CRASH",
  "POSSIBLE_SKID",
  "POSSIBLE_INCIDENT",
];

export function alertTone(a: Alert): "critical" | "warn" | "info" {
  if (a.acknowledgedAt) return "info";
  const s = a.severity;
  if (s === "CRITICAL" || a.escalatedAt) return "critical";
  if (s === "WARNING") return "warn";
  return "info";
}
