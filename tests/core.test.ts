import test from "node:test";
import assert from "node:assert/strict";
import { App, parse } from "../backend/app.ts";
import { Memory } from "../backend/store.ts";
import { applyFix, emptyState, evaluate } from "../backend/tracking.ts";
import { along, validateRoute } from "../backend/route.ts";
import { venueFromPlaces, VENUE_RADIUS_M } from "../backend/domain/places.ts";
import type {
  Alert,
  Fix,
  RiderState,
  LatLng,
  Snapshot,
} from "../shared/contract.ts";

const now = 1_800_000_000_000;
const point = (latitude = 12.3, timestamp = now): Fix => ({
  latitude,
  longitude: 76.6,
  timestamp,
  speed: 10,
  heading: null,
  accuracy: 5,
});
const member = (id: string): RiderState => ({
  ...emptyState(id),
  sharing: true,
  lastHeartbeatAt: now,
  motion: "MOVING",
  fix: point(),
  wasMoving: true,
});
const stopped = (id: string): RiderState => ({
  ...member(id),
  motion: "STOPPED",
  stoppedSince: now - 60000,
});

test("latest fix, speed, moving distance and no history or timestamp rollback", () => {
  const s = member("A");
  assert.ok(applyFix(s, point(12.3005, now + 5000), now + 5000));
  assert.ok(s.metres > 55 && s.metres < 56);
  assert.equal(s.speedKph, 36);
  assert.equal(s.movingSeconds, 5);
  assert.equal(applyFix(s, point(), now + 5000), false);
  assert.equal(s.fix?.latitude, 12.3005);
  assert.equal(
    Object.keys(s).filter((k) => Array.isArray((s as any)[k])).length,
    0,
  );
  assert.ok(
    applyFix(s, { ...point(12.3005, now + 10000), speed: null }, now + 10000),
  );
  assert.equal(s.motion, "STOPPED");
  assert.equal(s.stoppedSince, now + 10000);
});
test("invalid, stale, inaccurate and jumping coordinates never replace a good fix", () => {
  const s = member("A");
  for (const fix of [
    point(95),
    point(12, now - 21000),
    point(12, now + 9000),
    { ...point(), accuracy: 200 },
    point(13, now + 1000),
  ])
    assert.throws(() => applyFix(s, fix, now), { status: 422 });
  assert.deepEqual(s.fix, point());
  assert.throws(() => parse("{"), { status: 400 });
  assert.throws(() => parse("x".repeat(100001)), { status: 413 });
});
test("60 s solo stop, one alert per incident, resumption clears it", () => {
  const a = stopped("A"),
    b = member("B"),
    list: Alert[] = [];
  evaluate([a, b], list, now - 1);
  assert.equal(list.length, 0);
  evaluate([a, b], list, now);
  assert.equal(list[0]?.type, "UNEXPECTED_STOP");
  evaluate([a, b], list, now + 1);
  assert.equal(list.length, 1);
  a.motion = "MOVING";
  evaluate([a, b], list, now + 2);
  assert.equal(list.length, 0);
});
test("no unexpected stop on a planned pause, shared stop or stale position", () => {
  for (const group of [
    [{ ...stopped("A"), pause: "fuel" as const }, member("B")],
    [stopped("A"), stopped("B"), member("C"), member("D")],
    [{ ...stopped("A"), fix: point(12.3, now - 21000) }, member("B")],
    [stopped("A")],
  ]) {
    const alerts: Alert[] = [];
    evaluate(group, alerts, now);
    assert.deepEqual(alerts, []);
  }
});
test("stop at a nearby Google Places venue suppresses the false stop alert", () => {
  const place = (latitude: number, types: string[], text: string) => ({
    location: { latitude, longitude: 76.6 },
    types,
    displayName: { text },
  });
  const origin = { latitude: 12.3, longitude: 76.6 };
  const data = {
    places: [
      place(13.5, ["gas_station"], "Far Fuel"),
      place(12.3015, ["restaurant", "cafe"], "Cafe Stop"),
      place(12.3005, ["gas_station"], "Indian Oil"),
      place(12.302, ["park"], "City Park"),
    ],
  };
  const near = venueFromPlaces(data, origin);
  assert.equal(near?.kind, "fuel");
  assert.equal(near?.name, "Indian Oil");
  assert.ok(near!.distanceM < VENUE_RADIUS_M);
  assert.equal(venueFromPlaces(data, origin, 50)?.name ?? "none", "none");
  // A rider stopped at the fuel station gives no UNEXPECTED_STOP alert.
  const a = { ...stopped("A"), venue: { ...near!, at: now } },
    list: Alert[] = [];
  evaluate([a, member("B")], list, now);
  assert.deepEqual(list, []);
  // A venue found after the alert opened closes the alert.
  const b = stopped("A"),
    open: Alert[] = [];
  evaluate([b, member("C")], open, now);
  assert.equal(open[0]?.type, "UNEXPECTED_STOP");
  b.venue = { ...near!, at: now + 1000 };
  evaluate([b, member("C")], open, now + 1000);
  assert.deepEqual(open, []);
});
test("heartbeat timeout is independent of GPS, including all riders offline", () => {
  const riders = [member("A"), member("B")],
    alerts: Alert[] = [];
  evaluate(riders, alerts, now + 89999);
  assert.equal(alerts.length, 0);
  evaluate(riders, alerts, now + 90000);
  assert.deepEqual(
    alerts.map((a) => a.type),
    ["SIGNAL_LOST", "SIGNAL_LOST"],
  );
  alerts[0].acknowledgedAt = now + 95000;
  evaluate(riders, alerts, now + 179999);
  assert.ok(!alerts[1].escalatedAt);
  evaluate(riders, alerts, now + 180000);
  assert.ok(alerts[1].escalatedAt);
  assert.ok(!alerts[0].escalatedAt);
  for (const r of riders) r.lastHeartbeatAt = now + 180100;
  evaluate(riders, alerts, now + 180100);
  assert.deepEqual(alerts, []);
});
test("route match follows bends and rejects ambiguity, off-route and coarse data", () => {
  const pts: LatLng[] = [
    [12.3, 76.6],
    [12.302, 76.6],
    [12.302, 76.602],
    [12.3, 76.602],
  ];
  const progress = along(pts, { ...point(), longitude: 76.602 });
  assert.ok(progress && progress > 650 && progress < 670);
  assert.equal(along(undefined, point()), undefined);
  assert.equal(along(pts, point(12.32)), undefined);
  assert.equal(along([...pts, pts[0]], point()), undefined);
  assert.equal(along([pts[0], [12.35, 76.6]], point()), undefined);
  assert.throws(
    () =>
      validateRoute([
        [12, 99],
        [95, 2],
      ]),
    { status: 400 },
  );
});
test("gap must exceed 1 km continuously for 15 seconds with fresh shared-track fixes", () => {
  const a = member("A"),
    b = member("B"),
    list: Alert[] = [];
  a.progress = 50;
  b.progress = 1050;
  evaluate([a, b], list, now - 16000);
  b.progress = 1051;
  evaluate([a, b], list, now);
  assert.equal(list.length, 0);
  evaluate([a, b], list, now + 14999);
  assert.equal(list.length, 0);
  evaluate([a, b], list, now + 15000);
  assert.equal(list[0]?.type, "FALLING_BEHIND");
  b.pause = "break";
  evaluate([a, b], list, now + 16000);
  assert.equal(list.length, 0);
});
async function setup() {
  const events = new Map<string, Snapshot>();
  const app = new App(new Memory(), {
    async push(id, data) {
      events.set(id, data as Snapshot);
    },
  });
  const owner = await app.api("POST", "/api/v1/trips", "", {
    tripName: "Test",
    organizerName: "Asha",
  });
  const path = "/api/v1/trips/" + owner.tripId;
  const code = "/api/v1/invitations/" + owner.inviteCode;
  const join = (name: string) => app.api("POST", code + "/join", "", { name });
  const call = (who: { token: string }, action: string, body: object = {}) =>
    app.api("POST", path + action, "Bearer " + who.token, body);
  return { app, owner, path, code, join, call, events };
}
test("concurrent joins, unique names, minimal preview, organizer-only start and close", async () => {
  const { app, path, code, owner, join, call } = await setup();
  const [b] = await Promise.all([join("Ravi"), join("Surya")]);
  assert.deepEqual(await app.api("GET", code), {
    count: 3,
    active: false,
    organizer: "Asha",
    name: "Test",
  });
  await assert.rejects(join(" ravi "), { status: 409 });
  await assert.rejects(app.api("GET", path), { status: 401 });
  await assert.rejects(call(b, "/start"), { status: 403 });
  await assert.rejects(call(b, "/end"), { status: 403 });
  const s = await call(owner, "/start");
  assert.equal(s.riders.length, 3);
  assert.doesNotMatch(JSON.stringify(s), /"hash"|"token"/);
  await call(owner, "/end");
  await assert.rejects(join("New"), { status: 404 });
});
test("one-use ticket, sharing opt-in, sender binding, authorization and withdrawal", async () => {
  const { app, events, owner, join, call } = await setup();
  const b = await join("Ravi");
  await call(owner, "/start");
  const { ticket } = await call(b, "/ticket");
  await app.connect(ticket, "socket");
  await assert.rejects(app.connect(ticket, "another"), { status: 401 });
  const gps = () =>
    app.message("socket", {
      action: "locationUpdate",
      participantId: owner.participantId,
      ...point(12.31, Date.now()),
    });
  await assert.rejects(gps(), { status: 409 });
  await app.message("socket", { action: "heartbeat", startSharing: true });
  await gps();
  const riders = events.get("socket")!.riders;
  assert.equal(riders[0].fix, undefined);
  assert.equal(riders[1].fix?.latitude, 12.31);
  const help = await call(b, "/help");
  const ack = "/alerts/" + help.alerts[0].id + "/acknowledge";
  await assert.rejects(call(owner, ack), { status: 403 });
  assert.ok((await call(b, ack)).alerts[0].acknowledgedAt);
  assert.equal((await call(b, "/stop-sharing")).riders[1].fix, undefined);
  await call(b, "/leave");
  await assert.rejects(gps(), { status: 403 });
  events.clear();
  await call(owner, "/end");
  assert.equal(events.size, 0);
});
test("separate ride cannot read or subscribe to this ride", async () => {
  const { app, path, call, owner, events } = await setup();
  const other = await app.api("POST", "/api/v1/trips", "", {
    tripName: "Second",
    organizerName: "Elsewhere",
  });
  await assert.rejects(app.api("GET", path, "Bearer " + other.token), {
    status: 401,
  });
  const { ticket } = await app.api(
    "POST",
    "/api/v1/trips/" + other.tripId + "/ticket",
    "Bearer " + other.token,
  );
  await app.connect(ticket, "foreign");
  await call(owner, "/start");
  assert.equal(events.size, 0);
  await assert.rejects(call(owner, "/simulate", { mode: "lost" }), {
    status: 403,
  });
});

test("a pair stopping together is exempt from lag while another rider continues", () => {
  const a = stopped("A"),
    b = stopped("B"),
    c = member("C");
  a.progress = 0;
  b.progress = 10;
  c.progress = 1300;
  const alerts: Alert[] = [];
  evaluate([a, b, c], alerts, now);
  evaluate([a, b, c], alerts, now + 16000);
  assert.deepEqual(alerts, []);
});
import { Database } from "../backend/database.ts";
import { motion, convoy, notifications } from "../backend/intelligence.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("SQLite restores authenticated trips, rejects conflicting changes and protects private fields", async () => {
  const folder = mkdtempSync(join(tmpdir(), "fog-test-"));
  const path = join(folder, "test.sqlite");
  let db = new Database(path);
  try {
    const io = { push: async () => {} };
    let app = new App(db, io);
    const args = {
      tripName: "Fog",
      organizerName: "A",
      contact: "+919876543210",
    };
    await assert.rejects(app.api("POST", "/api/v1/trips", "", args), {
      status: 422,
    });
    const s = await app.api("POST", "/api/v1/trips", "", {
      ...args,
      consent: true,
    });
    const url = "/api/v1/trips/" + s.tripId;
    const auth = "Bearer " + s.token;
    const old = (await db.load(s.tripId))!;
    await app.api("POST", url + "/start", auth);
    assert.equal(await db.commit(old, old), false);
    db.sql.close();
    db = new Database(path);
    app = new App(db, io);
    const snapshot = await app.api("GET", url, auth);
    assert.equal(snapshot.status, "ACTIVE");
    assert.ok(!JSON.stringify(snapshot).includes(args.contact));
    assert.ok(!JSON.stringify(snapshot).includes(old.members[0].hash));
    const trip = (await db.load(s.tripId))!;
    const rider = {
      ...member(s.participantId),
      speedKph: 40,
      pause: "fuel" as const,
    };
    const event = { at: now, linear: 35, rotation: 200 };
    assert.equal(motion(trip, rider, { ...event, rotation: 0 }, now), false);
    assert.equal(motion(trip, rider, event, now), true);
    assert.equal(motion(trip, rider, event, now), false);
    assert.equal(trip.alerts[0].type, "POSSIBLE_CRASH");
    evaluate([], trip.alerts, now + 90001);
    notifications(trip);
    assert.equal(trip.alerts[0].notification, "SIMULATED");
    await app.api("POST", url + "/end", auth);
    assert.equal((await db.load(s.tripId))!.members[0].contact, undefined);
  } finally {
    db.sql.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
test("shared pause, stale GPS and group outage remain distinct", () => {
  const states = [stopped("a"), stopped("b"), member("c")];
  assert.equal(convoy(states, now).paused, true);
  assert.equal(convoy(states, now + 25000).stale, 3);
  assert.equal(convoy(states, now + 25000).outage, false);
  evaluate(states, [], now + 91000);
  assert.equal(convoy(states, now + 91000).outage, true);
});
test("off-route needs sustained evidence and clears on return", () => {
  const r = { ...member("a"), offRouteSince: now - 29000 };
  const alerts: Alert[] = [];
  evaluate([r], alerts, now);
  assert.equal(alerts.length, 0);
  r.fix = point(12.3, now + 2000);
  evaluate([r], alerts, now + 2000);
  assert.equal(alerts[0].type, "ROUTE_DEVIATION");
  evaluate([{ ...r, offRouteSince: undefined }], alerts, now + 3000);
  assert.equal(alerts.length, 0);
});

test("speed and motion sensor samples are validated before alerts", () => {
  const s = member("A");
  assert.throws(() => applyFix(s, { ...point(), speed: 90 }, now), {
    status: 422,
  });
  assert.throws(() => applyFix(s, { ...point(), speed: -1 }, now), {
    status: 422,
  });
  const trip: any = { alerts: [] };
  const slow = { ...member("B"), speedKph: 8 };
  assert.equal(
    motion(trip, slow, { linear: 35, rotation: 300, at: now }, now),
    false,
  );
  assert.throws(
    () =>
      motion(trip, { ...member("C"), speedKph: 40 }, { linear: -5, rotation: 300, at: now }, now),
    { status: 422 },
  );
  assert.equal(
    motion(trip, { ...member("D"), speedKph: 40 }, { linear: 35, rotation: 300, at: now }, now),
    true,
  );
  assert.equal(trip.alerts.at(-1).type, "POSSIBLE_CRASH");
  assert.equal(
    motion(trip, { ...member("E"), speedKph: 40 }, { linear: 13, rotation: 270, at: now }, now),
    true,
  );
  assert.equal(trip.alerts.at(-1).type, "POSSIBLE_SKID");
});

test("Google polyline route decodes to map points", async () => {
  const { decodePolyline } = await import("../backend/domain/directions.ts");
  const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
  assert.equal(pts.length, 3);
  assert.ok(Math.abs(pts[0][0] - 38.5) < 1e-6 && Math.abs(pts[0][1] + 120.2) < 1e-6);
  assert.ok(Math.abs(pts[1][0] - 40.7) < 1e-6 && Math.abs(pts[1][1] + 120.95) < 1e-6);
  assert.ok(Math.abs(pts[2][0] - 43.252) < 1e-6 && Math.abs(pts[2][1] + 126.453) < 1e-6);
});

test("Google traffic ratio gives level and jam state raises an alert", async () => {
  const { classifyTraffic } = await import("../backend/domain/traffic.ts");
  assert.equal(classifyTraffic(100, 100), "CLEAR");
  assert.equal(classifyTraffic(130, 100), "SLOW");
  assert.equal(classifyTraffic(170, 100), "JAMMED");
  const a = { ...member("A"), speedKph: 32, traffic: "CLEAR" as const };
  const b = {
    ...member("B"),
    speedKph: 40,
    progress: 100,
    traffic: "JAMMED" as "CLEAR" | "SLOW" | "JAMMED",
  };
  const alerts: Alert[] = [];
  evaluate([a, b], alerts, now);
  assert.equal(a.traffic, "CLEAR");
  assert.equal(b.traffic, "JAMMED");
  assert.equal(
    alerts.find((x) => x.type === "STUCK_IN_TRAFFIC")?.participantId,
    "B",
  );
  b.traffic = "CLEAR";
  evaluate([a, b], alerts, now + 1000);
  assert.equal(alerts.some((x) => x.type === "STUCK_IN_TRAFFIC"), false);
});

test("organizer marks stops for all riders and intel posts speeds and gaps", async () => {
  const { app, path, owner, join, call } = await setup();
  const b = await join("Ravi");
  await call(owner, "/start");
  const stop = {
    kind: "TEA",
    label: "Chai point",
    latitude: 12.31,
    longitude: 76.64,
  };
  await assert.rejects(call(b, "/stops", stop), { status: 403 });
  const added = await call(owner, "/stops", stop);
  assert.equal(added.stops.length, 1);
  assert.equal(added.stops[0].kind, "TEA");
  const view = await app.api("GET", path, "Bearer " + b.token);
  assert.equal(view.stops[0].label, "Chai point");
  assert.ok(Array.isArray(view.intel.riders));
  const removed = await call(
    owner,
    "/stops/" + added.stops[0].id + "/remove",
  );
  assert.equal(removed.stops.length, 0);
  await assert.rejects(call(owner, "/stops", { ...stop, latitude: 95 }), {
    status: 422,
  });
});

test("intel lists every rider speed and pairwise distance", async () => {
  const { buildIntel } = await import("../backend/domain/monitor.ts");
  const t: any = {
    members: [
      { participantId: "A", name: "Asha", role: "ORGANIZER" },
      { participantId: "B", name: "Ravi", role: "MEMBER" },
    ],
    states: [
      { ...member("A"), speedKph: 36, progress: 0 },
      {
        ...member("B"),
        speedKph: 7,
        progress: 500,
        traffic: "JAMMED",
        fix: point(12.305),
      },
    ],
  };
  const intel = buildIntel(t, now);
  assert.equal(intel.riders.length, 2);
  assert.equal(intel.riders[0].speedKph, 36);
  assert.equal(intel.riders[1].traffic, "JAMMED");
  assert.ok(intel.jams.includes("B"));
  assert.equal(intel.pairs.length, 1);
  assert.ok(intel.pairs[0].metres > 500);
  assert.equal(intel.pairs[0].roadMetres, 500);
});
