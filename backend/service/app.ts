import {
  randomBytes,
  createHash,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Trip, Store, Transport } from "../data/store.ts";
import {
  check,
  Problem,
  applyFix,
  emptyState,
  evaluate,
  makeAlert,
  refreshAlertStatus,
  severityOf,
  mapUrl,
  alertRisk,
} from "../domain/tracking.ts";
import {
  FRESH_MS,
  STOP_MS,
  type Alert,
  type AlertEvidence,
  type GroupStatus,
  type LatLng,
  type Snapshot,
  type SocketEvent,
} from "../../shared/contract.ts";

import { validateRoute, along } from "../domain/route.ts";
import { fetchRoute } from "../domain/directions.ts";
import {
  fetchVenue,
  VENUE_CHECK_AFTER_MS,
  VENUE_RECHECK_MS,
  type Venue,
} from "../domain/places.ts";
import {
  contact,
  convoy,
  motion,
  notifications,
} from "../domain/intelligence.ts";
import { choose, drive, sampleRoad } from "../domain/demo.ts";
import { buildIntel } from "../domain/monitor.ts";
import { refreshTripTraffic } from "../domain/traffic.ts";
const id = () => randomBytes(12).toString("base64url");
const secret = () => randomBytes(32).toString("base64url");
const hash = (x: string) => createHash("sha256").update(x).digest("hex");
function label(t: unknown, max: number) {
  check(
    typeof t === "string" &&
      t.trim() &&
      t.trim().length <= max &&
      !/[\x00-\x1f\x7f]/.test(t),
    400,
    "Please enter a valid name.",
  );
  return t.trim();
}
const nowSec = () => Math.floor(Date.now() / 1000);
const activeMember = (m: { membershipStatus?: "ACTIVE" | "LEFT" }) =>
  (m.membershipStatus ?? "ACTIVE") === "ACTIVE";
const evidenceOf = (fix: {
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp: number;
}): AlertEvidence => ({
  latitude: fix.latitude,
  longitude: fix.longitude,
  accuracy: fix.accuracy,
  timestamp: fix.timestamp,
  mapUrl: mapUrl(fix.latitude, fix.longitude),
});
function groupStatusOf(
  t: Trip,
  c: ReturnType<typeof convoy>,
): GroupStatus {
  if (t.status === "COMPLETED") return "COMPLETED";
  if (t.status === "CREATED") return "LOBBY";
  if (c.outage) return "OUTAGE";
  if (t.alerts.some((a) => !a.acknowledgedAt && a.type !== "GROUP_OUTAGE"))
    return "ATTENTION";
  if (c.paused) return "PAUSED";
  if (c.moving > 0) return "MOVING";
  return "IDLE";
}
function snapshot(t: Trip): Snapshot {
  const now = Date.now();
  const c = convoy(t.states, now);
  const members = t.members.filter(activeMember);
  const matched = t.states.filter(
    (s) =>
      members.some((m) => m.participantId === s.participantId) &&
      s.sharing &&
      !s.signalLost &&
      s.fix &&
      now - s.fix.timestamp <= FRESH_MS &&
      !s.pause &&
      s.progress !== undefined,
  );
  const lead = matched.length
    ? Math.max(...matched.map((s) => s.progress!))
    : undefined;
  const tail = matched.length
    ? Math.min(...matched.map((s) => s.progress!))
    : undefined;
  return {
    type: "TRIP_SNAPSHOT",
    tripId: t.tripId,
    version: t.version,
    name: t.name,
    destination: t.destination,
    convoy: c,
    groupStatus: t.groupStatus ?? groupStatusOf(t, c),
    organizerId:
      t.organizerId ?? members.find((m) => m.role === "ORGANIZER")?.participantId,
    participantCount: members.length,
    createdAt: t.createdAt,
    startedAt: t.startedAt,
    completedAt: t.completedAt,
    demo: t.demo,
    route: t.route,
    stops: t.stops ?? [],
    intel: buildIntel(t, now),
    status: t.status,
    expiresAt: t.expiresAt,
    inviteCode: t.status === "COMPLETED" ? "" : t.inviteCode,
    alerts: t.alerts,
    resolvedAlerts: t.resolvedAlerts ?? [],
    emergencyEvents: t.emergencyEvents ?? [],
    riders: members.map(({ participantId, name, role, ready }) => {
      const s = t.states.find((s) => s.participantId === participantId);
      const base = s ?? emptyState(participantId);
      const inMatched = !!s && matched.includes(s);
      return {
        ready,
        name,
        role,
        ...base,
        risk: alertRisk(t.alerts, participantId),
        distanceToLeaderM:
          inMatched && lead !== undefined ? lead - s!.progress! : undefined,
        distanceToTailM:
          inMatched && tail !== undefined ? s!.progress! - tail : undefined,
      };
    }),
  };
}
function applyVenues(
  states: Trip["states"],
  venues: Map<string, Venue | undefined>,
  now: number,
) {
  let changed = false;
  for (const s of states) {
    if (!venues.has(s.participantId)) continue;
    const v = venues.get(s.participantId);
    if (v) s.venue = { ...v, at: now };
    else delete s.venue;
    s.venueCheckedAt = now;
    changed = true;
  }
  return changed;
}
export class App {
  private trafficBusy = new Set<string>();
  private routeTried = new Map<string, number>();
  private venueBusy = new Set<string>();
  constructor(
    public db: Store,
    public io: Transport,
  ) {}
  async get(tripId: string) {
    check(/^[a-zA-Z0-9_-]{16}$/.test(tripId), 404, "Ride not found.");
    const t = await this.db.load(tripId);
    check(
      t && t.expiresAt > nowSec(),
      404,
      "This ride has expired or no longer exists.",
    );
    t.resolvedAlerts ??= [];
    t.emergencyEvents ??= [];
    return t;
  }
  async notify(t: Trip, events: SocketEvent[] = []) {
    const data = snapshot(t);
    const sockets = (await this.db.list(t.tripId)).filter(
      (c) =>
        !c.connectionId.startsWith("ticket:") &&
        c.expiresAt > nowSec() &&
        t.members.some(
          (r) => r.participantId === c.participantId && activeMember(r),
        ),
    );
    await Promise.allSettled(
      sockets.flatMap((c) => [
        ...events.map((e) => this.io.push(c.connectionId, e)),
        this.io.push(c.connectionId, data),
      ]),
    );
  }
  // A conditional trip version serializes joins, end-of-ride, GPS and timers across invocations.
  async update(tripId: string, change: (t: Trip) => boolean) {
    for (let tries = 0; tries < 10; tries++) {
      const before = await this.get(tripId),
        t = structuredClone(before);
      const now = Date.now();
      if (!change(t)) return before;
      t.resolvedAlerts ??= [];
      t.emergencyEvents ??= [];
      evaluate(t.states, t.alerts, now);
      if (t.status === "ACTIVE") {
        const c = convoy(t.states, now);
        const outageIndex = t.alerts.findIndex(
          (a) => a.type === "GROUP_OUTAGE",
        );
        if (c.outage && outageIndex < 0) {
          t.alerts.push(
            makeAlert(
              "GROUP_OUTAGE",
              t.organizerId ??
                t.members.find((m) => m.role === "ORGANIZER")?.participantId ??
                "",
              now,
            ),
          );
        } else if (!c.outage && outageIndex >= 0) {
          t.alerts.splice(outageIndex, 1);
        }
      }
      for (const a of t.alerts) {
        a.severity ??= severityOf(a.type);
        const s = t.states.find((x) => x.participantId === a.participantId);
        if (s?.fix) a.lastKnown = evidenceOf(s.fix);
        a.evidence ??= a.lastKnown;
        if (a.acknowledgedAt && !a.acknowledgedBy)
          a.acknowledgedBy = a.participantId;
        refreshAlertStatus(a);
      }
      // Archive alerts that this evaluation resolved.
      for (const old of before.alerts) {
        if (t.alerts.some((a) => a.id === old.id)) continue;
        if (t.resolvedAlerts.some((a) => a.id === old.id)) continue;
        const resolved: Alert = {
          ...old,
          resolvedAt: now,
          status: "RESOLVED",
          severity: old.severity ?? severityOf(old.type),
        };
        refreshAlertStatus(resolved);
        t.resolvedAlerts.push(resolved);
      }
      if (t.resolvedAlerts.length > 100)
        t.resolvedAlerts = t.resolvedAlerts.slice(-100);
      notifications(t);
      for (const a of t.alerts) refreshAlertStatus(a);
      const c2 = convoy(t.states, now);
      t.groupStatus = groupStatusOf(t, c2);
      t.version++;
      if (await this.db.commit(before, t)) {
        const events: SocketEvent[] = [];
        const at = now;
        const push = (
          type: SocketEvent["type"],
          data: Record<string, unknown>,
        ) => events.push({ type, tripId, at, data });
        if (before.status !== t.status)
          push("RIDE_STATUS", { status: t.status });
        const beforeIds = new Set(before.members.map((m) => m.participantId));
        for (const m of t.members) {
          if (!beforeIds.has(m.participantId))
            push("PARTICIPANT_JOINED", {
              participantId: m.participantId,
              name: m.name,
              role: m.role,
            });
          else {
            const old = before.members.find(
              (x) => x.participantId === m.participantId,
            );
            if (old && activeMember(old) && !activeMember(m))
              push("PARTICIPANT_LEFT", {
                participantId: m.participantId,
                name: m.name,
              });
          }
        }
        for (const a of t.alerts) {
          const old = before.alerts.find((x) => x.id === a.id);
          if (!old) push("ALERT_CREATED", { alert: a });
          else if (
            old.acknowledgedAt !== a.acknowledgedAt ||
            old.escalatedAt !== a.escalatedAt ||
            old.notification !== a.notification ||
            old.status !== a.status
          )
            push("ALERT_UPDATED", { alert: a });
        }
        for (const a of before.alerts)
          if (!t.alerts.some((x) => x.id === a.id))
            push("ALERT_RESOLVED", {
              alertId: a.id,
              participantId: a.participantId,
              type: a.type,
            });
        const oldEvents = new Map(
          (before.emergencyEvents ?? []).map((e) => [e.id, e]),
        );
        for (const e of t.emergencyEvents) {
          const old = oldEvents.get(e.id);
          if (!old || old.status !== e.status)
            push("EMERGENCY_EVENT", { event: e });
        }
        if (
          JSON.stringify(before.stops ?? []) !== JSON.stringify(t.stops ?? [])
        )
          push("STOPS_UPDATED", { stops: t.stops ?? [] });
        const intelAfter = buildIntel(t, now);
        if (JSON.stringify(buildIntel(before, now)) !== JSON.stringify(intelAfter))
          push("INTEL_UPDATE", { intel: intelAfter });
        if (before.groupStatus !== t.groupStatus)
          push("GROUP_STATUS", { groupStatus: t.groupStatus });
        await this.notify(t, events);
        return t;
      }
      await sleep(Math.random() * Math.min(150, 4 * 2 ** tries));
    }
    throw new Problem(409, "The ride is busy. Please retry.");
  }
  // Re-evaluate even when every phone has lost its connection.
  async tick(tripId: string) {
    const current = await this.get(tripId).catch(() => undefined);
    const key = process.env.GOOGLE_MAPS_API_KEY;
    let traffic: Awaited<ReturnType<typeof refreshTripTraffic>> | undefined;
    if (
      current &&
      current.status === "ACTIVE" &&
      !current.demo &&
      key &&
      !this.trafficBusy.has(tripId)
    ) {
      this.trafficBusy.add(tripId);
      try {
        traffic = await refreshTripTraffic(current, key, Date.now());
      } finally {
        this.trafficBusy.delete(tripId);
      }
    }
    // Route from the organizer's first fix to the destination address, once per ride.
    let route: LatLng[] | undefined;
    if (
      current &&
      current.status === "ACTIVE" &&
      !current.demo &&
      key &&
      !current.route &&
      current.destination?.trim() &&
      Date.now() - (this.routeTried.get(tripId) ?? 0) > 60_000
    ) {
      const organizerId =
        current.organizerId ??
        current.members.find((m) => m.role === "ORGANIZER")?.participantId;
      const org = current.states.find(
        (s) => s.participantId === organizerId,
      );
      if (
        org?.fix &&
        org.sharing &&
        !org.signalLost &&
        Date.now() - org.fix.timestamp <= FRESH_MS
      ) {
        this.routeTried.set(tripId, Date.now());
        route = await fetchRoute(key, org.fix, current.destination.trim());
      }
    }
    // Google Places lookup for riders who stopped and did not move: a stop at a
    // fuel station or restaurant is a planned pause, not an unexpected stop.
    const venues =
      key && current ? await this.lookupVenues(tripId, current, key) : undefined;
    return this.update(tripId, (t) => {
      if (t.status !== "ACTIVE") return false;
      const now = Date.now();
      if (t.demo) {
        if (now - (t.states[0]?.fix?.timestamp ?? 0) < 1900) return false;
        drive(t, now);
        return true;
      }
      let changed = false;
      if (route) {
        t.route = route;
        changed = true;
        for (const s of t.states) {
          if (!s.fix) continue;
          const evidence: { confidence?: number } = {};
          s.progress = along(t.route, s.fix, evidence);
          s.routeConfidence = evidence.confidence ?? 0;
        }
      }
      if (venues) changed = applyVenues(t.states, venues, now) || changed;
      if (traffic) {
        for (const s of t.states) {
          const hit = traffic.get(s.participantId);
          if (!hit) continue;
          if (s.traffic !== hit.level) {
            s.traffic = hit.level;
            changed = true;
          }
          if (s.trafficAt !== hit.at) {
            s.trafficAt = hit.at;
            changed = true;
          }
        }
      }
      const prior = JSON.stringify([t.states, t.alerts]);
      evaluate(t.states, t.alerts, now);
      return changed || prior !== JSON.stringify([t.states, t.alerts]);
    });
  }
  // Ask Google Places about riders who stopped long enough to need a venue check.
  private async lookupVenues(tripId: string, current: Trip, key: string) {
    if (
      current.status !== "ACTIVE" ||
      current.demo ||
      this.venueBusy.has(tripId)
    )
      return undefined;
    const at = Date.now();
    const due = current.states.filter(
      (s) =>
        s.sharing &&
        !s.signalLost &&
        !s.pause &&
        s.motion === "STOPPED" &&
        s.stoppedSince !== undefined &&
        at - s.stoppedSince >= VENUE_CHECK_AFTER_MS &&
        !!s.fix &&
        at - s.fix.timestamp <= FRESH_MS &&
        at - (s.venueCheckedAt ?? 0) >= VENUE_RECHECK_MS,
    );
    if (!due.length) return undefined;
    this.venueBusy.add(tripId);
    try {
      return new Map(
        await Promise.all(
          due.map(async (s) => [s.participantId, await fetchVenue(key, s.fix!)] as const),
        ),
      );
    } finally {
      this.venueBusy.delete(tripId);
    }
  }
  // Called on AWS from the WebSocket handler: the timer ticks once a minute, so a
  // rider who stops at a fuel station between ticks gets the venue check at once.
  async venueGuard(tripId: string) {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key) return;
    const current = await this.get(tripId).catch(() => undefined);
    if (!current) return;
    const venues = await this.lookupVenues(tripId, current, key);
    if (!venues) return;
    await this.update(tripId, (t) => {
      if (t.status !== "ACTIVE" || t.demo) return false;
      const now = Date.now();
      let changed = false;
      for (const s of t.states) {
        if (!venues.has(s.participantId)) continue;
        // Only apply if this rider is still stopped at the checked place.
        if (
          s.motion !== "STOPPED" ||
          s.pause ||
          s.stoppedSince === undefined ||
          !s.fix ||
          now - s.fix.timestamp > FRESH_MS
        )
          continue;
        const v = venues.get(s.participantId);
        if (v) s.venue = { ...v, at: now };
        else delete s.venue;
        s.venueCheckedAt = now;
        changed = true;
      }
      return changed;
    });
  }
  auth(t: Trip, bearer: string) {
    const [, pid, raw] =
      bearer.match(/^Bearer ([\w-]{16})\.([\w-]{43})$/) ?? [];
    const user = t.members.find((m) => m.participantId === pid);
    check(
      user &&
        raw &&
        timingSafeEqual(Buffer.from(user.hash), Buffer.from(hash(raw))) &&
        activeMember(user) &&
        (user.expiresAt === undefined || user.expiresAt > nowSec()),
      401,
      "Your ride session is invalid.",
    );
    return user;
  }
  async api(
    method: string,
    path: string,
    auth = "",
    body: any = {},
  ): Promise<any> {
    const key = method + " " + path;
    check(
      body && typeof body === "object" && !Array.isArray(body),
      400,
      "Invalid JSON object.",
    );
    if (key === "GET /api/health")
      return { application: "FogSaathi", status: "UP" };
    const isDemo = key === "POST /api/v1/demo";
    if (key === "POST /api/v1/trips" || isDemo) {
      if (isDemo)
        body = { tripName: "Mysuru morning ride", organizerName: "Nikhil" };
      const tripId = id(),
        participantId = id(),
        raw = secret();
      const createdAt = nowSec();
      const t: Trip = {
        tripId,
        version: 1,
        name: label(body.tripName, 60),
        destination: body.destination ? label(body.destination, 80) : undefined,
        inviteCode: tripId + "." + id(),
        status: "CREATED",
        organizerId: participantId,
        groupStatus: "LOBBY",
        createdAt,
        members: [
          {
            participantId,
            name: label(body.organizerName, 28),
            role: "ORGANIZER",
            contact: contact(body),
            contactConsent: body.contact ? true : undefined,
            hash: hash(raw),
            joinedAt: createdAt,
            membershipStatus: "ACTIVE",
            expiresAt: createdAt + 43200,
          },
        ],
        states: [],
        alerts: [],
        resolvedAlerts: [],
        emergencyEvents: [],
        route: validateRoute(body.route),
        expiresAt: createdAt + 43200,
      };
      if (isDemo) {
        t.status = "ACTIVE";
        t.groupStatus = "MOVING";
        t.startedAt = createdAt;
        t.demoStarted = Date.now();
        t.expiresAt = nowSec() + 1800;
        t.route = sampleRoad;
        t.members[0].expiresAt = t.expiresAt;
        t.stops = [
          {
            id: randomUUID(),
            kind: "TEA",
            label: "Tea stop",
            latitude: sampleRoad[150][0],
            longitude: sampleRoad[150][1],
            createdAt: Date.now(),
            createdBy: participantId,
          },
        ];
        for (const name of ["Ravi", "Surya"])
          t.members.push({
            participantId: id(),
            name,
            role: "MEMBER",
            hash: hash(secret()),
            joinedAt: createdAt,
            membershipStatus: "ACTIVE",
            expiresAt: t.expiresAt,
          });
        choose(t, "ride", Date.now());
      }
      check(
        await this.db.commit(undefined, t),
        409,
        "Try creating the ride again.",
      );
      return {
        tripId,
        participantId,
        token: participantId + "." + raw,
        inviteCode: t.inviteCode,
      };
    }
    const inv = path.match(
      /^\/api\/v1\/invitations\/([\w-]{16}\.[\w-]{16})(\/join)?$/,
    );
    if (inv) {
      const tripId = inv[1].split(".")[0];
      const valid = (t: Trip) =>
        check(
          !t.demo && t.inviteCode === inv[1] && t.status !== "COMPLETED",
          404,
          "This invite is invalid or closed.",
        );
      if (!inv[2] && method === "GET") {
        const t = await this.get(tripId);
        valid(t);
        const active = t.members.filter(activeMember);
        return {
          name: t.name,
          organizer: t.members.find((m) => m.role === "ORGANIZER")!.name,
          count: active.length,
          active: t.status === "ACTIVE",
        };
      }
      if (inv[2] && method === "POST") {
        const participantId = id(),
          raw = secret(),
          name = label(body.name, 28);
        await this.update(tripId, (t) => {
          valid(t);
          const active = t.members.filter(activeMember);
          check(
            active.length < 12,
            409,
            "Ride full. This prototype supports twelve riders.",
          );
          check(
            !active.some((m) => m.name.toLowerCase() === name.toLowerCase()),
            409,
            "That name is in use. Add an initial.",
          );
          const joinedAt = nowSec();
          t.members.push({
            participantId,
            name,
            role: "MEMBER",
            contact: contact(body),
            contactConsent: body.contact ? true : undefined,
            hash: hash(raw),
            joinedAt,
            membershipStatus: "ACTIVE",
            expiresAt: Math.min(joinedAt + 43200, t.expiresAt),
          });
          return true;
        });
        return { tripId, participantId, token: participantId + "." + raw };
      }
    }
    const m = path.match(/^\/api\/v1\/trips\/([\w-]+)(.*)$/);
    check(m, 404, "Unknown endpoint.");
    const [, tripId, action] = m;
    const first = await this.get(tripId);
    const person = this.auth(first, auth);
    if (method === "GET") {
      // Demo rides advance on the server timer. On AWS the timer runs once a minute,
      // so the demo page polls and the server steps the demo on each request.
      if (!action && first.demo && first.status === "ACTIVE") {
        await this.tick(tripId).catch(() => {});
        return snapshot(await this.get(tripId));
      }
      if (!action) return snapshot(first);
      if (action === "/participants") return snapshot(first).riders;
      if (action === "/alerts") return first.alerts;
      if (action === "/alerts/resolved") return first.resolvedAlerts;
      if (action === "/emergency-events") return first.emergencyEvents;
    }
    check(method === "POST", 404, "Unknown endpoint.");
    if (action === "/ticket") {
      check(first.status !== "COMPLETED", 410, "Ride ended.");
      const ticket = secret();
      await this.db.bind({
        tripId,
        participantId: person.participantId,
        connectionId: "ticket:" + hash(ticket),
        expiresAt: nowSec() + 30,
      });
      return { ticket };
    }
    const result = await this.update(tripId, (t) => {
      const user = this.auth(t, auth),
        pid = user.participantId;
      check(t.status !== "COMPLETED", 410, "Ride ended.");
      if (action === "/stops") {
        check(user.role === "ORGANIZER", 403, "Only the organizer can mark stops.");
        const kind = body.kind ?? "TEA";
        check(
          ["TEA", "BREAK", "FUEL", "OTHER"].includes(kind),
          422,
          "Choose a valid stop type.",
        );
        const fallback: Record<string, string> = {
          TEA: "Tea stop",
          BREAK: "Break stop",
          FUEL: "Fuel stop",
          OTHER: "Stop",
        };
        const name =
          typeof body.label === "string" && body.label.trim()
            ? body.label.trim()
            : fallback[kind];
        check(
          name.length <= 40 && !/[\x00-\x1f\x7f]/.test(name),
          422,
          "Use a short stop name.",
        );
        const { latitude, longitude } = body;
        check(
          typeof latitude === "number" &&
            Number.isFinite(latitude) &&
            Math.abs(latitude) <= 90 &&
            typeof longitude === "number" &&
            Number.isFinite(longitude) &&
            Math.abs(longitude) <= 180,
          422,
          "Choose a valid stop point on the map.",
        );
        t.stops ??= [];
        check(t.stops.length < 20, 409, "This ride already has 20 stops.");
        t.stops.push({
          id: randomUUID(),
          kind,
          label: name,
          latitude,
          longitude,
          createdAt: Date.now(),
          createdBy: pid,
        });
        return true;
      }
      const stopRemove = action.match(/^\/stops\/([\w-]+)\/remove$/);
      if (stopRemove) {
        check(
          user.role === "ORGANIZER",
          403,
          "Only the organizer can remove stops.",
        );
        const list = t.stops ?? [];
        const i = list.findIndex((s) => s.id === stopRemove[1]);
        check(i >= 0, 404, "That stop is gone.");
        list.splice(i, 1);
        t.stops = list;
        return true;
      }
      if (action === "/simulate") {
        check(t.demo && user.role === "ORGANIZER", 403, "Demo rides only.");
        choose(t, body.mode, Date.now());
        return true;
      }
      if (action === "/ready") {
        check(
          t.status === "CREATED" && typeof body.ready === "boolean",
          409,
          "Readiness is only available in the lobby.",
        );
        user.ready = body.ready;
        return true;
      }
      if (action === "/contact") {
        user.contact = contact(body);
        user.contactConsent = user.contact ? true : undefined;
        return true;
      }
      if (action === "/start" || action === "/end") {
        check(
          user.role === "ORGANIZER",
          403,
          "Only the organizer can do that.",
        );
        if (action === "/start") {
          t.status = "ACTIVE";
          t.startedAt = nowSec();
        } else {
          t.status = "COMPLETED";
          t.completedAt = nowSec();
          t.groupStatus = "COMPLETED";
          t.alerts = [];
          t.states = [];
          delete t.route;
          for (const m of t.members) {
            delete m.contact;
            delete m.contactConsent;
          }
          for (const e of t.emergencyEvents) {
            if (e.status === "PENDING" || e.status === "SUBMITTED") {
              e.status = "FAILED";
              e.updatedAt = Date.now();
            }
          }
        }
      } else if (action === "/leave" || action === "/stop-sharing") {
        if (action === "/leave") {
          check(user.role !== "ORGANIZER", 409, "End this ride to close it.");
          user.membershipStatus = "LEFT";
          user.leftAt = nowSec();
          delete user.contact;
          delete user.contactConsent;
        }
        t.states = t.states.filter((s) => s.participantId !== pid);
        t.alerts = t.alerts.filter((a) => a.participantId !== pid);
      } else {
        check(t.status === "ACTIVE", 409, "Ride has not started.");
        const ack = action.match(/^\/alerts\/([\w-]+)\/acknowledge$/);
        if (ack) {
          const a = t.alerts.find((a) => a.id === ack[1]);
          check(a, 404, "That alert is closed.");
          const isGroup = a.type === "GROUP_OUTAGE";
          check(
            a.participantId === pid ||
              (isGroup && user.role === "ORGANIZER"),
            403,
            "Only the affected rider can check in.",
          );
          a.acknowledgedAt ??= Date.now();
          a.acknowledgedBy = pid;
          refreshAlertStatus(a);
        } else if (action === "/help") {
          if (
            !t.alerts.some(
              (a) =>
                a.participantId === pid &&
                a.type === "HELP" &&
                !a.acknowledgedAt,
            )
          ) {
            t.alerts = t.alerts.filter(
              (a) => a.participantId !== pid || a.type !== "HELP",
            );
            t.alerts.push(makeAlert("HELP", pid, Date.now()));
          }
        } else throw new Problem(404, "Unknown endpoint.");
      }
      return true;
    });
    return action === "/leave" ? { left: true } : snapshot(result);
  }
  async connect(ticket: string, connectionId: string) {
    const claim = await this.db.take("ticket:" + hash(ticket));
    check(claim && claim.expiresAt > nowSec(), 401, "Invalid socket ticket.");
    const t = await this.get(claim.tripId);
    const m = t.members.find((x) => x.participantId === claim.participantId);
    check(
      t.status !== "COMPLETED" &&
        m &&
        activeMember(m) &&
        (m.expiresAt === undefined || m.expiresAt > nowSec()),
      403,
      "Ride membership required.",
    );
    await this.db.bind({ ...claim, connectionId, expiresAt: t.expiresAt });
  }
  async message(connectionId: string, data: any) {
    const c = await this.db.lookup(connectionId);
    check(c && c.expiresAt > nowSec(), 401, "Reconnect to this ride.");
    check(data && typeof data === "object", 400, "Expected a socket message.");
    const { tripId, participantId } = c;
    const member = (t: Trip) => {
      const m = t.members.find((m) => m.participantId === participantId);
      check(m && activeMember(m), 403, "Membership ended.");
      check(
        m.expiresAt === undefined || m.expiresAt > nowSec(),
        403,
        "Your ride session expired.",
      );
    };
    if (data.action === "getSnapshot") {
      const t = await this.get(tripId);
      member(t);
      return this.io.push(connectionId, snapshot(t));
    }
    let venueDue = false;
    await this.update(tripId, (t) => {
      member(t);
      check(!t.demo, 403, "Simulation only.");
      check(t.status === "ACTIVE", 409, "Tracking is inactive.");
      let s = t.states.find((s) => s.participantId === participantId);
      if (data.action === "heartbeat") {
        if (!s) {
          check(
            data.startSharing === true,
            409,
            "Enable location sharing first.",
          );
          s = emptyState(participantId);
          s.sharing = true;
          t.states.push(s);
        }
        s.lastHeartbeatAt = Date.now();
        if (["break", "fuel", "resume"].includes(data.breakMode)) {
          s.pause = data.breakMode === "resume" ? undefined : data.breakMode;
          delete s.stoppedSince;
          delete s.wasMoving;
        }
        return true;
      }
      if (data.action === "motionEvent") {
        check(s?.sharing, 409, "Start sharing first.");
        return motion(t, s, data, Date.now());
      }
      check(data.action === "locationUpdate", 400, "Unknown socket action.");
      check(s, 409, "Enable location sharing first.");
      const priorTime = s.fix?.timestamp;
      const changed = applyFix(s, data, Date.now());
      // Before the stop alert fires, ask Google Places if the rider is at a venue.
      // Local mode checks every second in tick; this helps AWS where tick is per minute.
      venueDue =
        s.motion === "STOPPED" &&
        s.stoppedSince !== undefined &&
        Date.now() - s.stoppedSince >= STOP_MS - 10_000 &&
        Date.now() - (s.venueCheckedAt ?? 0) >= VENUE_RECHECK_MS;
      if (changed) {
        const evidence: { nearest?: number; confidence?: number } = {};
        s.progress = along(t.route, s.fix!, evidence);
        s.routeConfidence = evidence.confidence ?? (t.route ? 0 : undefined);
        if (!priorTime || s.fix!.timestamp - priorTime > 20000)
          delete s.offRouteSince;
        if (
          evidence.nearest !== undefined &&
          evidence.nearest > 100 &&
          s.motion === "MOVING"
        ) {
          s.offRouteSince ??= s.fix!.timestamp;
        } else delete s.offRouteSince;
      }
      return changed;
    });
    if (venueDue && process.env.GOOGLE_MAPS_API_KEY)
      await this.venueGuard(tripId).catch(() => {});
  }
}
export function parse(body: string) {
  check(Buffer.byteLength(body) <= 100000, 413, "Request too large.");
  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new Problem(400, "Malformed JSON.");
  }
}
export function errorResult(e: unknown) {
  if (e instanceof Problem) return { status: e.status, message: e.message };
  console.error("Request failed", e instanceof Error ? e.name : "Unknown");
  return { status: 500, message: "Unable to update the ride. Please retry." };
}
