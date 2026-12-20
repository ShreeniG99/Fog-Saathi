import type { ClientMessage, Fix } from "../../../shared/contract.ts";
import { bearing, distance } from "../../../shared/distance.ts";

const SEND_EVERY_MS = 4_000;
const HEARTBEAT_MS = 15_000;

type LocationMessage = Extract<ClientMessage, { action: "locationUpdate" }>;

export type LocalFix = Fix & { course?: number };

/**
 * Shares this phone's position while the page is open.
 * - A heartbeat every 15 s (well inside the 90 s lost-contact rule), even without GPS.
 * - At most one fix every 4 s. Only the latest fix is kept; old fixes are never replayed,
 *   because the server rejects anything older than its freshness window anyway.
 */
export class Tracker {
  private watchId?: number;
  private hbTimer?: ReturnType<typeof setInterval>;
  private flushTimer?: ReturnType<typeof setInterval>;
  private lastSentAt = 0;
  private lastWakeAt = 0;
  private latest?: LocationMessage;
  private prev?: LocalFix;
  running = false;
  private send: (m: ClientMessage) => boolean;
  private onFix: (f: LocalFix) => void;
  private onIssue: (message: string | undefined) => void;

  constructor(
    send: (m: ClientMessage) => boolean,
    onFix: (f: LocalFix) => void,
    onIssue: (message: string | undefined) => void,
  ) {
    this.send = send;
    this.onFix = onFix;
    this.onIssue = onIssue;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.heartbeat();
    if (!("geolocation" in navigator)) {
      this.onIssue("This browser cannot share location.");
    } else {
      this.watchId = navigator.geolocation.watchPosition(
        (p) => this.handle(p),
        (err) => this.onIssue(geoMessage(err)),
        { enableHighAccuracy: true, maximumAge: 2_000, timeout: 20_000 },
      );
    }
    this.hbTimer = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
    // Send a fix that arrived inside the 4 s throttle window without waiting for the next GPS event.
    this.flushTimer = setInterval(() => this.flush(false), 1000);
  }

  stop() {
    this.running = false;
    if (this.watchId !== undefined) navigator.geolocation.clearWatch(this.watchId);
    clearInterval(this.hbTimer);
    clearInterval(this.flushTimer);
    this.watchId = undefined;
  }

  /** The first heartbeat opts this rider in; later ones keep the connection marked alive. */
  heartbeat(breakMode?: "break" | "fuel" | "resume") {
    if (!this.running) return false;
    return this.send({
      action: "heartbeat",
      startSharing: true,
      ...(breakMode ? { breakMode } : {}),
    });
  }

  /** After a reconnect or app switch: opt in again, send the newest fix, and ask for a fresh one. */
  resume() {
    if (!this.running) return;
    this.heartbeat();
    if (this.latest && Date.now() - this.latest.timestamp < 20_000) this.flush(true);
    // The watch can be slow to wake after the page was hidden. Ask for one fresh fix now.
    const now = Date.now();
    if (now - this.lastWakeAt < 2_000) return;
    this.lastWakeAt = now;
    navigator.geolocation?.getCurrentPosition(
      (p) => this.handle(p),
      () => {},
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 },
    );
  }

  private handle(p: GeolocationPosition) {
    const c = p.coords;
    if (c.accuracy > 100) {
      this.onIssue("Weak GPS signal. Keep the phone near a window.");
      return;
    }
    this.onIssue(undefined);
    const fix: LocalFix = {
      latitude: c.latitude,
      longitude: c.longitude,
      accuracy: Math.round(c.accuracy * 10) / 10,
      speed:
        c.speed !== null && Number.isFinite(c.speed) && c.speed >= 0 && c.speed <= 85
          ? c.speed
          : null,
      heading:
        c.heading !== null && Number.isFinite(c.heading) && c.heading >= 0 && c.heading <= 360
          ? c.heading
          : null,
      timestamp: Math.round(Math.min(p.timestamp, Date.now())),
    };
    // Course over ground from two fixes when the device gives no heading.
    if (this.prev && distance(this.prev, fix) > 15) fix.course = bearing(this.prev, fix);
    else fix.course = fix.heading ?? this.prev?.course;
    if (!this.prev || distance(this.prev, fix) > 15) this.prev = fix;
    this.onFix(fix);
    this.latest = {
      action: "locationUpdate",
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy: fix.accuracy,
      speed: fix.speed,
      heading: fix.heading,
      timestamp: fix.timestamp,
    };
    this.flush(false);
  }

  private flush(force: boolean) {
    if (!this.latest) return;
    const now = Date.now();
    if (!force && now - this.lastSentAt < SEND_EVERY_MS) return;
    if (this.send(this.latest)) this.lastSentAt = now;
  }
}

function geoMessage(err: GeolocationPositionError) {
  if (err.code === err.PERMISSION_DENIED)
    return "Location is blocked. Allow location for this site in your browser settings.";
  if (err.code === err.POSITION_UNAVAILABLE) return "No GPS signal yet.";
  return "Still waiting for GPS…";
}

/** Ask for location once, from a tap, so the browser shows its prompt at a sensible moment. */
export function requestLocation(): Promise<"granted" | "denied" | "unavailable"> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve("unavailable");
    navigator.geolocation.getCurrentPosition(
      () => resolve("granted"),
      (e) => resolve(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });
}
