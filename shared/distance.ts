// Great-circle distance and bearing, shared by the backend and the web app.
type Point = { latitude: number; longitude: number };

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Haversine distance in metres. */
export function distance(a: Point, b: Point): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Length of a route of [lat, lng] points in metres. */
export function routeMetres(route: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++)
    total += distance(
      { latitude: route[i - 1][0], longitude: route[i - 1][1] },
      { latitude: route[i][0], longitude: route[i][1] },
    );
  return total;
}

/** Initial bearing from a to b in degrees, 0–360 (0 = north). */
export function bearing(a: Point, b: Point): number {
  const φ1 = rad(a.latitude);
  const φ2 = rad(b.latitude);
  const Δλ = rad(b.longitude - a.longitude);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Smallest difference between two headings, 0–180 degrees. */
export function headingGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
