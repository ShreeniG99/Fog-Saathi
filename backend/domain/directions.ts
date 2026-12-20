import type { LatLng } from "../../shared/contract.ts";
import { distance } from "../../shared/distance.ts";

// Driving route from a start point to a destination address, from Google Maps Routes API.
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

/** Decode a Google encoded polyline into [lat, lng] points. */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let i = 0,
    lat = 0,
    lng = 0;
  while (i < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0,
        shift = 0,
        b: number;
      do {
        b = encoded.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i <= encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

// Subdivide long segments so route matching and progress tracking work on straight roads.
function densify(points: LatLng[], stepM = 200): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < points.length; i++) {
    const [lat, lng] = points[i];
    if (i > 0) {
      const [plat, plng] = points[i - 1];
      const seg = distance(
        { latitude: plat, longitude: plng },
        { latitude: lat, longitude: lng },
      );
      if (seg > stepM) {
        const n = Math.ceil(seg / stepM);
        for (let k = 1; k < n; k++)
          out.push([plat + ((lat - plat) * k) / n, plng + ((lng - plng) * k) / n]);
      }
    }
    out.push(points[i]);
  }
  return out;
}

export async function fetchRoute(
  key: string,
  origin: { latitude: number; longitude: number },
  destination: string,
  timeoutMs = 5000,
): Promise<LatLng[] | undefined> {
  try {
    const res = await fetch(ROUTES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.polyline.encodedPolyline",
      },
      body: JSON.stringify({
        origin: {
          location: {
            latLng: { latitude: origin.latitude, longitude: origin.longitude },
          },
        },
        destination: { address: destination },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        units: "METRIC",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    const data: any = await res.json();
    const encoded = data?.routes?.[0]?.polyline?.encodedPolyline;
    if (typeof encoded !== "string" || !encoded) return undefined;
    const path = densify(decodePolyline(encoded));
    return path.length >= 2 ? path : undefined;
  } catch {
    return undefined;
  }
}
