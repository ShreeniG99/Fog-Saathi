import type { Trip } from "../data/store.ts";
import {
  FRESH_MS,
  TRAFFIC_JAM_RATIO,
  TRAFFIC_SLOW_RATIO,
  TRAFFIC_REFRESH_MS,
  type LatLng,
  type TrafficLevel,
} from "../../shared/contract.ts";

// Live traffic comes from Google Maps Routes API (TRAFFIC_AWARE_OPTIMAL).
// The API returns two travel times: duration with traffic, and staticDuration
// without traffic. Their ratio gives the traffic level for the road ahead.
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const LOOKAHEAD_M = 2000;

export function classifyTraffic(
  durationSec: number,
  staticSec: number,
): TrafficLevel {
  if (!(durationSec > 0) || !(staticSec > 0)) return "CLEAR";
  const ratio = durationSec / staticSec;
  if (ratio >= TRAFFIC_JAM_RATIO) return "JAMMED";
  if (ratio >= TRAFFIC_SLOW_RATIO) return "SLOW";
  return "CLEAR";
}

const rad = Math.PI / 180;
function metres(a: LatLng, b: LatLng) {
  const h =
    Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) *
      Math.cos(b[0] * rad) *
      Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function pointAhead(
  route: LatLng[],
  progress: number,
  ahead: number,
): LatLng | undefined {
  if (!route.length) return undefined;
  if (route.length === 1) return route[0];
  const target = progress + ahead;
  let acc = 0;
  for (let i = 1; i < route.length; i++) {
    const seg = metres(route[i - 1], route[i]);
    if (seg > 0 && acc + seg >= target) {
      const f = (target - acc) / seg;
      return [
        route[i - 1][0] + f * (route[i][0] - route[i - 1][0]),
        route[i - 1][1] + f * (route[i][1] - route[i - 1][1]),
      ];
    }
    acc += seg;
  }
  return route[route.length - 1];
}

type Destination =
  | { latLng: { latitude: number; longitude: number } }
  | { address: string };

function destinationFor(t: Trip, state: Trip["states"][number]): Destination | undefined {
  if (t.route?.length) {
    const ahead = pointAhead(t.route, state.progress ?? 0, LOOKAHEAD_M);
    if (ahead) {
      const fix: LatLng = [state.fix!.latitude, state.fix!.longitude];
      if (metres(fix, ahead) >= 100)
        return { latLng: { latitude: ahead[0], longitude: ahead[1] } };
    }
  }
  if (t.destination?.trim()) return { address: t.destination.trim() };
  return undefined;
}

function parseSeconds(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return 0;
  const n = Number(value.replace(/s$/, ""));
  return Number.isFinite(n) ? n : 0;
}

export async function fetchTraffic(
  key: string,
  origin: { latitude: number; longitude: number },
  destination: Destination,
  timeoutMs = 4000,
): Promise<TrafficLevel | undefined> {
  try {
    const res = await fetch(ROUTES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.duration,routes.staticDuration",
      },
      body: JSON.stringify({
        origin: {
          location: {
            latLng: {
              latitude: origin.latitude,
              longitude: origin.longitude,
            },
          },
        },
        destination:
          "address" in destination
            ? { address: destination.address }
            : { location: { latLng: destination.latLng } },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE_OPTIMAL",
        units: "METRIC",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    const data: any = await res.json();
    const route = data?.routes?.[0];
    if (!route) return undefined;
    return classifyTraffic(
      parseSeconds(route.duration),
      parseSeconds(route.staticDuration),
    );
  } catch {
    return undefined;
  }
}

export type TrafficHit = { level: TrafficLevel; at: number };

// Fetch fresh Google traffic for riders whose last check is old enough.
export async function refreshTripTraffic(
  t: Trip,
  key: string,
  now: number,
  timeoutMs = 4000,
): Promise<Map<string, TrafficHit>> {
  const out = new Map<string, TrafficHit>();
  const due = t.states.filter(
    (s) =>
      s.sharing &&
      !s.signalLost &&
      !s.pause &&
      !!s.fix &&
      now - s.fix.timestamp <= FRESH_MS &&
      now - (s.trafficAt ?? 0) >= TRAFFIC_REFRESH_MS,
  );
  await Promise.all(
    due.map(async (s) => {
      const destination = destinationFor(t, s);
      if (!destination) return;
      const level = await fetchTraffic(key, s.fix!, destination, timeoutMs);
      if (level) out.set(s.participantId, { level, at: now });
    }),
  );
  return out;
}
