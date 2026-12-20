import { distance } from "../../shared/distance.ts";

// Venue lookup near a stopped rider, from Google Places API (New) Nearby Search.
// A stop beside a fuel station or a restaurant is usually a planned pause,
// so the engine does not raise a false "unexpected stop" alert.
const PLACES_URL = "https://places.googleapis.com/v1/places:searchNearby";
export const VENUE_RADIUS_M = 120;
export const VENUE_CHECK_AFTER_MS = 20_000;
export const VENUE_RECHECK_MS = 60_000;

const FUEL_TYPES = ["gas_station", "convenience_store"];
const BREAK_TYPES = [
  "restaurant",
  "cafe",
  "fast_food_restaurant",
  "meal_takeaway",
  "meal_delivery",
  "rest_stop",
];
const INCLUDED_TYPES = [...FUEL_TYPES, ...BREAK_TYPES];

export type Venue = { kind: "fuel" | "break"; name: string; distanceM: number };

type Place = {
  types?: string[];
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
};

/** Pick the nearest fuel or break venue within the radius from a Places response. */
export function venueFromPlaces(
  data: any,
  origin: { latitude: number; longitude: number },
  radiusM = VENUE_RADIUS_M,
): Venue | undefined {
  const places: Place[] = Array.isArray(data?.places) ? data.places : [];
  let best: Venue | undefined;
  for (const p of places) {
    const loc = p.location;
    if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude))
      continue;
    const types = Array.isArray(p.types) ? p.types : [];
    const kind = types.some((t) => FUEL_TYPES.includes(t))
      ? "fuel"
      : types.some((t) => BREAK_TYPES.includes(t))
        ? "break"
        : undefined;
    if (!kind) continue;
    const d = distance(origin, {
      latitude: loc.latitude,
      longitude: loc.longitude,
    });
    if (d > radiusM) continue;
    if (!best || d < best.distanceM) {
      best = {
        kind,
        name: p.displayName?.text?.trim() || (kind === "fuel" ? "Fuel station" : "Break spot"),
        distanceM: Math.round(d),
      };
    }
  }
  return best;
}

export async function fetchVenue(
  key: string,
  origin: { latitude: number; longitude: number },
  timeoutMs = 4000,
): Promise<Venue | undefined> {
  try {
    const res = await fetch(PLACES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.types,places.location",
      },
      body: JSON.stringify({
        includedTypes: INCLUDED_TYPES,
        maxResultCount: 10,
        rankPreference: "DISTANCE",
        locationRestriction: {
          circle: {
            center: { latitude: origin.latitude, longitude: origin.longitude },
            radius: VENUE_RADIUS_M,
          },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    return venueFromPlaces(await res.json(), origin);
  } catch {
    return undefined;
  }
}
