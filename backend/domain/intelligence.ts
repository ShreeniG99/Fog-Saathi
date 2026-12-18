import type { Trip } from "../data/store.ts";
import {
  FRESH_MS,
  SIGNAL_MS,
  STOP_MS,
  ESCALATION_MS,
  LAG_MS,
  ROUTE_DEVIATION_MS,
  GROUP_PAUSE_MS,
  GROUP_PAUSE_DISTANCE_M,
  type RiderState,
  type Alert,
  type EmergencyEvent,
} from "../../shared/contract.ts";
import { distance } from "../../shared/distance.ts";
import { randomUUID } from "node:crypto";
import { check } from "./errors.ts";
import { makeAlert } from "./tracking.ts";

export function contact(body: any) {
  if (!body.contact) return;
  check(
    body.consent === true &&
      typeof body.contact === "string" &&
      /^\+[1-9]\d{7,14}$/.test(body.contact),
    422,
    "Use an international phone number and confirm consent.",
  );
  return body.contact as string;
}

export function convoy(states: RiderState[], now: number) {
  const live = states.filter((s) => s.sharing);
  const fresh = live.filter(
    (s) =>
      !s.signalLost &&
      s.fix &&
      now - s.fix.timestamp <= FRESH_MS &&
      s.fix.accuracy <= 40,
  );
  const stopped = fresh.filter((s) => s.motion === "STOPPED");
  const road = fresh.flatMap((s) =>
    s.progress === undefined || s.pause ? [] : [s.progress],
  );
  const paused =
    live.length >= 2 &&
    stopped.some(
      (a) =>
        stopped.filter(
          (b) =>
            distance(a.fix!, b.fix!) <= GROUP_PAUSE_DISTANCE_M &&
            ((a.pause && b.pause) ||
              (a.stoppedSince != null &&
                b.stoppedSince != null &&
                Math.abs(a.stoppedSince - b.stoppedSince) <= GROUP_PAUSE_MS)),
        ).length >= Math.max(2, Math.ceil(live.length * 0.6)),
    );
  return {
    moving: fresh.filter((s) => s.motion === "MOVING").length,
    stopped: stopped.length,
    stale: live.length - fresh.length,
    paused,
    outage: live.length > 1 && live.every((s) => s.signalLost),
    spread: road.length > 1 ? Math.max(...road) - Math.min(...road) : undefined,
  };
}

// Experimental thresholds. Require recent movement plus two independent sensor channels.
export function motion(t: Trip, s: RiderState, event: any, now: number) {
  const { linear, rotation, at } = event;
  check(
    [linear, rotation, at].every(Number.isFinite) &&
      linear >= 0 &&
      linear <= 300 &&
      rotation >= 0 &&
      rotation <= 4000 &&
      Math.abs(now - at) <= 5000,
    422,
    "Invalid motion sample.",
  );
  if (
    !s.fix ||
    s.fix.accuracy > 35 ||
    now - s.fix.timestamp > 10000 ||
    s.signalLost ||
    (s.speedKph ?? 0) < 12
  )
    return false;
  const type =
    linear >= 28 && rotation >= 160
      ? "POSSIBLE_CRASH"
      : linear >= 12 && rotation >= 260
        ? "POSSIBLE_SKID"
        : undefined;
  if (
    !type ||
    t.alerts.some(
      (a) =>
        a.participantId === s.participantId &&
        a.type === type &&
        (!a.acknowledgedAt || now - a.at < 30000),
    )
  )
    return false;
  t.alerts = t.alerts.filter(
    (a) => a.participantId !== s.participantId || a.type !== type,
  );
  t.alerts.push(makeAlert(type, s.participantId, now));
  // Crash and skid suppress the ordinary unexpected-stop timer.
  s.incidentAt = now;
  delete s.stoppedSince;
  return true;
}

const maskPhone = (phone: string) =>
  phone.length <= 6
    ? "••••"
    : phone.slice(0, 3) + "•".repeat(Math.max(3, phone.length - 6)) + phone.slice(-3);

export function notifications(t: Trip) {
  t.emergencyEvents ??= [];
  // Advance simulated SMS states: PENDING -> SUBMITTED -> DELIVERED / FAILED.
  for (const e of t.emergencyEvents) {
    if (e.status === "PENDING") {
      e.status = "SUBMITTED";
      e.submittedAt = Date.now();
      e.updatedAt = e.submittedAt;
    } else if (e.status === "SUBMITTED") {
      const member = t.members.find((m) => m.participantId === e.participantId);
      const ok = !!member?.contact && member.contactConsent !== false;
      e.status = ok ? "DELIVERED" : "FAILED";
      e.deliveredAt = Date.now();
      e.updatedAt = e.deliveredAt;
    }
  }
  for (const a of t.alerts) {
    if (
      !a.escalatedAt ||
      a.acknowledgedAt ||
      a.notification ||
      t.demo ||
      t.status !== "ACTIVE"
    )
      continue;
    const member = t.members.find((m) => m.participantId === a.participantId);
    const consented = !!member?.contact && member.contactConsent !== false;
    a.notification = consented ? "SIMULATED" : "NO_CONSENT";
    if (consented && member?.contact) {
      const existing = t.emergencyEvents.find((e) => e.alertId === a.id);
      if (!existing) {
        const now = Date.now();
        const ev: EmergencyEvent = {
          id: randomUUID(),
          alertId: a.id,
          participantId: a.participantId,
          alertType: a.type,
          status: "PENDING",
          recipient: maskPhone(member.contact),
          createdAt: now,
          updatedAt: now,
        };
        t.emergencyEvents.push(ev);
      }
    }
  }
  // Keep the newest 100 simulated records.
  if (t.emergencyEvents.length > 100)
    t.emergencyEvents = t.emergencyEvents.slice(-100);
}

export const ALERT_WINDOWS = {
  SIGNAL_MS,
  STOP_MS,
  ESCALATION_MS,
  LAG_MS,
  ROUTE_DEVIATION_MS,
  GROUP_PAUSE_MS,
  GROUP_PAUSE_DISTANCE_M,
};
export type { Alert };
