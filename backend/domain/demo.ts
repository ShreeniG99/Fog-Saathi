import type { Trip } from "../data/store.ts";
import type { DemoMode, LatLng } from "../../shared/contract.ts";
import { check } from "./errors.ts";
import { emptyState } from "./tracking.ts";
import { motion } from "./intelligence.ts";
import { randomUUID } from "node:crypto";

// Synthetic northbound track. Never sent to real riders or a tile service.
export const sampleRoad: LatLng[] = Array.from({ length: 241 }, (_, i) => [
  12.3 + i * 0.00072,
  76.642 + 0.0022 * Math.sin(i * 0.23) + 0.0012 * Math.sin(i * 0.52),
]);
const lengths = sampleRoad.map((p, i) =>
  i
    ? Math.hypot(
        (p[0] - sampleRoad[i - 1][0]) * 111195,
        (p[1] - sampleRoad[i - 1][1]) * 108640,
      )
    : 0,
);
function onRoad(metres: number): LatLng {
  for (let i = 1; i < lengths.length; i++) {
    if (metres < lengths[i]) {
      const [a, b] = sampleRoad[i - 1],
        [c, d] = sampleRoad[i],
        f = metres / lengths[i];
      return [a + f * (c - a), b + f * (d - b)];
    }
    metres -= lengths[i];
  }
  return sampleRoad[sampleRoad.length - 1];
}
export function choose(t: Trip, mode: DemoMode, now: number) {
  check(
    [
      "ride",
      "traffic",
      "crash",
      "skid",
      "deviation",
      "outage",
      "stop",
      "lag",
      "lost",
      "help",
      "ack",
      "break",
      "incident",
    ].includes(mode),
    400,
    "Unknown scenario.",
  );
  if (mode === "ack") {
    const a = t.alerts.find(
      (a) =>
        a.participantId === t.members[1].participantId && !a.acknowledgedAt,
    );
    check(a, 409, "No open demo alert.");
    a.acknowledgedAt = now;
    return;
  }
  t.demo = mode;
  t.modeSince = now;
  t.alerts = [];
  if (mode === "incident" || mode === "help")
    t.alerts.push({
      id: randomUUID(),
      participantId: t.members[mode === "incident" ? 0 : 1].participantId,
      type: mode === "incident" ? "POSSIBLE_INCIDENT" : "HELP",
      at: now,
    });
  drive(t, now);
  if (mode === "crash" || mode === "skid")
    motion(
      t,
      t.states[1],
      { linear: mode === "crash" ? 35 : 16, rotation: 300, at: now },
      now,
    );
}
export function drive(t: Trip, now: number) {
  const elapsed = (now - t.demoStarted!) / 1000;
  const start = (t.modeSince! - t.demoStarted!) / 1000;
  t.states = t.members.map(({ participantId }, i) => {
    const s = emptyState(participantId),
      ravi = i === 1,
      lost = (ravi && t.demo === "lost") || t.demo === "outage",
      lag = ravi && t.demo === "lag",
      jammed = ravi && t.demo === "traffic";
    const stopped = t.demo === "break" || (ravi && t.demo === "stop");
    // On a group break the cars park near each other so the group pause rule applies.
    const offsets = t.demo === "break" ? [0, -40, 45] : [0, -235, 225];
    const m =
      ((12 * (stopped || lost ? start : elapsed)) % 15500) +
      2450 +
      offsets[i] -
      (lag ? 1100 : 0);
    const [latitude, longitude] = onRoad(m);
    Object.assign(s, {
      sharing: true,
      fix: {
        latitude,
        longitude,
        speed: stopped ? 0 : 12,
        heading: null,
        accuracy: 5,
        timestamp: lost ? t.modeSince! - 91000 : now,
      },
      lastHeartbeatAt: lost ? t.modeSince! - 91000 : now,
      speedKph: stopped ? 0 : jammed ? 7 : 43.2,
      motion: stopped ? "STOPPED" : "MOVING",
      traffic: jammed ? "JAMMED" : "CLEAR",
      slowSince: jammed ? t.modeSince! - 31000 : undefined,
      progress: m,
      metres: m,
      movingSeconds: m / 12,
      wasMoving: true,
      stoppedSince: stopped ? t.modeSince! - 61000 : undefined,
      behindSince: lag ? t.modeSince! - 16000 : undefined,
    });
    if (ravi && t.demo === "deviation") {
      s.offRouteSince = t.modeSince! - 31000;
      delete s.progress;
      s.fix!.longitude += 0.002;
    }
    if (t.demo === "break") s.pause = "break";
    return s;
  });
}
