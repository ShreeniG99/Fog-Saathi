import { distance } from "../../shared/distance.ts";
import {
  FRESH_MS,
  SIGNAL_MS,
  STOP_MS,
  ESCALATION_MS,
  LAG_MS,
  ROUTE_DEVIATION_MS,
  LAG_THRESHOLD_M,
  MOVING_SPEED_KPH,
  TRAFFIC_SLOW_SPEED_KPH,
  TRAFFIC_JAM_SPEED_KPH,
  TRAFFIC_SLOW_MS,
  TRAFFIC_JAM_MS,
  type Fix,
  type Alert,
  type AlertType,
  type RiskLevel,
  type RiderState,
} from "../../shared/contract.ts";
import { randomUUID } from "node:crypto";

import { Problem, check } from "./errors.ts";
export { Problem, check } from "./errors.ts";
export const emptyState = (participantId: string): RiderState => ({
  participantId,
  sharing: false,
  metres: 0,
  movingSeconds: 0,
  motion: "UNKNOWN",
  risk: "NORMAL",
});
export function severityOf(type: AlertType): RiskLevel {
  switch (type) {
    case "POSSIBLE_CRASH":
    case "POSSIBLE_INCIDENT":
    case "HELP":
    case "GROUP_OUTAGE":
      return "CRITICAL";
    case "POSSIBLE_SKID":
    case "UNEXPECTED_STOP":
    case "SIGNAL_LOST":
      return "WARNING";
    case "FALLING_BEHIND":
    case "ROUTE_DEVIATION":
    case "STUCK_IN_TRAFFIC":
      return "CAUTION";
  }
}
export function makeAlert(
  type: AlertType,
  participantId: string,
  now: number,
): Alert {
  return {
    id: randomUUID(),
    type,
    participantId,
    at: now,
    status: "OPEN",
    severity: severityOf(type),
  };
}
export function refreshAlertStatus(a: Alert) {
  a.status = a.resolvedAt
    ? "RESOLVED"
    : a.acknowledgedAt
      ? "ACKNOWLEDGED"
      : a.escalatedAt
        ? "ESCALATED"
        : "OPEN";
}
export function mapUrl(latitude: number, longitude: number) {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}
const inRange = (x: unknown, min: number, max: number) =>
  typeof x === "number" && Number.isFinite(x) && x >= min && x <= max;
const INCIDENT_HOLD_MS = 120_000;
export function applyFix(s: RiderState, input: any, now: number) {
  check(s.sharing, 409, "Enable location sharing first.");
  const {
    latitude,
    longitude,
    accuracy,
    timestamp,
    speed = null,
    heading = null,
  } = input;
  check(
    inRange(latitude, -90, 90) &&
      inRange(longitude, -180, 180) &&
      inRange(accuracy, 0, 100) &&
      inRange(timestamp, now - FRESH_MS, now + 3000) &&
      Number.isSafeInteger(timestamp) &&
      (speed === null || inRange(speed, 0, 85)) &&
      (heading === null || inRange(heading, 0, 360)),
    422,
    "Waiting for a recent, accurate GPS fix.",
  );
  const prev = s.fix;
  if (prev && prev.timestamp >= timestamp) return false;
  const next: Fix = {
    latitude,
    longitude,
    accuracy,
    speed,
    heading,
    timestamp,
  };
  const dt = prev ? (timestamp - prev.timestamp) / 1000 : Infinity;
  const d = prev ? distance(prev, next) : 0;
  const noise = Math.max(3, ((prev?.accuracy ?? 0) + accuracy) / 2);
  if (prev && dt <= 20 && d > 85 * dt + noise)
    throw new Problem(422, "GPS jump ignored. Waiting for a better fix.");
  const usable =
    dt <= 20 && dt >= 0.5 && accuracy <= 40 && (prev?.accuracy ?? 0) <= 40;
  const v =
    speed ??
    (usable && d > noise
      ? d / dt
      : usable && dt >= 2 && noise <= 12
        ? 0
        : undefined);
  if (!usable) {
    delete s.stoppedSince;
    delete s.wasMoving;
  }
  s.fix = next;
  s.lastSeenAt = timestamp;
  s.speedKph = v === undefined ? undefined : v * 3.6;
  if (accuracy > 40 || v === undefined) {
    s.motion = "UNKNOWN";
    delete s.stoppedSince;
  } else if (v * 3.6 >= MOVING_SPEED_KPH) {
    s.motion = "MOVING";
    delete s.pause;
    s.wasMoving = true;
    delete s.stoppedSince;
    if (usable) {
      s.movingSeconds += dt;
      if (d > noise) s.metres += d;
    }
  } else {
    s.motion = "STOPPED";
    // A crash or skid motion event suppresses the ordinary stop timer.
    const incident =
      s.incidentAt !== undefined && now - s.incidentAt < INCIDENT_HOLD_MS;
    if (s.wasMoving && !s.pause && !incident) s.stoppedSince ??= now;
  }
  s.connection = "ONLINE";
  return true;
}
export function evaluate(states: RiderState[], alerts: Alert[], now: number) {
  const live = states.filter((s) => s.sharing);
  const fresh = (s: RiderState) =>
    !!s.fix && s.fix.timestamp >= now - FRESH_MS && !s.signalLost;
  for (const s of live) {
    s.signalLost = now - (s.lastHeartbeatAt ?? now) >= SIGNAL_MS;
    s.connection =
      s.signalLost || !s.fix
        ? s.signalLost
          ? "OFFLINE"
          : "ONLINE"
        : now - s.fix.timestamp > FRESH_MS
          ? "STALE"
          : "ONLINE";
  }
  // Traffic monitor: slow but moving riders become SLOW, then JAMMED after sustained low speed.
  for (const s of live) {
    if (!fresh(s) || s.motion !== "MOVING" || s.speedKph === undefined) {
      delete s.slowSince;
      s.traffic = "CLEAR";
      continue;
    }
    if (s.speedKph < TRAFFIC_SLOW_SPEED_KPH) {
      s.slowSince ??= now;
      const slowFor = now - s.slowSince;
      s.traffic =
        s.speedKph < TRAFFIC_JAM_SPEED_KPH && slowFor >= TRAFFIC_JAM_MS
          ? "JAMMED"
          : slowFor >= TRAFFIC_SLOW_MS
            ? "SLOW"
            : "CLEAR";
    } else {
      delete s.slowSince;
      s.traffic = "CLEAR";
    }
  }
  const matched = live.filter(
    (s) => fresh(s) && !s.pause && s.progress !== undefined,
  );
  const lead = Math.max(...matched.map((s) => s.progress!));
  for (const s of live) {
    const gap = matched.includes(s) ? lead - s.progress! : undefined;
    if (gap !== undefined && gap > LAG_THRESHOLD_M) s.behindSince ??= now;
    else delete s.behindSince;
    const others = live.filter((o) => o !== s && !o.pause);
    const moving = others.filter(
      (o) => fresh(o) && o.motion === "MOVING",
    ).length;
    const shared =
      s.motion === "STOPPED" &&
      s.stoppedSince !== undefined &&
      live.some(
        (o) =>
          o !== s &&
          fresh(o) &&
          o.motion === "STOPPED" &&
          o.fix &&
          s.fix &&
          distance(o.fix, s.fix) <= 100 &&
          (o.pause ||
            (o.stoppedSince !== undefined &&
              Math.abs(o.stoppedSince - s.stoppedSince!) <= 20000)),
      );
    if (shared) delete s.behindSince;
    const lag = s.behindSince !== undefined && now - s.behindSince >= LAG_MS;
    const incident =
      s.incidentAt !== undefined && now - s.incidentAt < INCIDENT_HOLD_MS;
    const stop =
      fresh(s) &&
      s.stoppedSince !== undefined &&
      now - s.stoppedSince >= STOP_MS &&
      s.motion === "STOPPED" &&
      !s.pause &&
      !shared &&
      !incident &&
      moving > others.length / 2;
    const deviation =
      fresh(s) &&
      s.offRouteSince !== undefined &&
      s.fix!.timestamp - s.offRouteSince >= ROUTE_DEVIATION_MS;
    const trafficJam = fresh(s) && !s.pause && s.traffic === "JAMMED";
    for (const type of [
      "ROUTE_DEVIATION",
      "SIGNAL_LOST",
      "UNEXPECTED_STOP",
      "FALLING_BEHIND",
      "STUCK_IN_TRAFFIC",
    ] as const) {
      const i = alerts.findIndex(
        (a) => a.type === type && a.participantId === s.participantId,
      );
      const trigger =
        type === "ROUTE_DEVIATION"
          ? deviation
          : type === "SIGNAL_LOST"
            ? s.signalLost
            : type === "FALLING_BEHIND"
              ? lag && !stop
              : type === "STUCK_IN_TRAFFIC"
                ? trafficJam
                : stop;
      if (trigger && i < 0)
        alerts.push(makeAlert(type, s.participantId, now));
      const cleared =
        type === "STUCK_IN_TRAFFIC"
          ? s.pause || (fresh(s) && s.traffic !== "JAMMED")
          : type === "ROUTE_DEVIATION" ||
            type === "SIGNAL_LOST" ||
            type === "FALLING_BEHIND" ||
            s.pause ||
            s.motion === "MOVING" ||
            s.signalLost;
      // A pause, resumption or outage closes a stop episode. Stale GPS alone does not resolve it.
      if (i >= 0 && !trigger && cleared) {
        alerts.splice(i, 1);
      }
    }
  }

  for (const a of alerts) {
    if (
      !a.acknowledgedAt &&
      !a.escalatedAt &&
      a.type !== "FALLING_BEHIND" &&
      a.type !== "ROUTE_DEVIATION" &&
      a.type !== "STUCK_IN_TRAFFIC" &&
      now - a.at >= ESCALATION_MS
    )
      a.escalatedAt = now;
    refreshAlertStatus(a);
  }
}
export function alertRisk(alerts: Alert[], participantId: string): RiskLevel {
  const mine = alerts.filter(
    (a) => a.participantId === participantId && !a.acknowledgedAt,
  );
  if (
    mine.some(
      (a) =>
        a.type === "POSSIBLE_CRASH" ||
        a.type === "POSSIBLE_INCIDENT" ||
        a.type === "HELP",
    )
  )
    return "CRITICAL";
  if (
    mine.some(
      (a) =>
        a.type === "POSSIBLE_SKID" ||
        a.type === "UNEXPECTED_STOP" ||
        a.type === "SIGNAL_LOST",
    )
  )
    return "WARNING";
  if (mine.length) return "CAUTION";
  return "NORMAL";
}
