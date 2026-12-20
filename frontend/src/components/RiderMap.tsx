import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Alert, IntelPair, LatLng, SnapshotRider, Stop } from "../../../shared/contract.ts";
import { riderView } from "../lib/convoy.ts";
import { initials, speed } from "../lib/format.ts";
import { Icon } from "./Icon.tsx";

// Street map tiles. Default is the public OpenStreetMap server, darkened in CSS (.tiles-dark)
// so it needs no API key. Set VITE_TILE_URL (and VITE_TILE_ATTRIBUTION) to use a keyed
// provider that already serves a dark style. Tile requests reveal only the map area viewed.
const CUSTOM_TILES = import.meta.env.VITE_TILE_URL;
const TILES = CUSTOM_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function markerHtml(r: SnapshotRider, me: boolean, critical: boolean, now: number) {
  const v = riderView(r, now);
  const state = critical ? "critical" : v;
  const sub =
    v === "moving" || v === "traffic"
      ? speed(r.speedKph)
      : v === "stopped"
        ? "Stopped"
        : v === "paused"
          ? r.pause === "fuel" ? "Fuel" : "Break"
          : v === "lost"
            ? "Last seen"
            : "";
  return `<div class="pin ${state}${me ? " me" : ""}">
    <span class="pin-dot">${esc(initials(r.name))}</span>
    <span class="pin-tag"><b>${me ? "You" : esc(r.name)}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</span>
  </div>`;
}

export function RiderMap({
  riders,
  meId,
  alerts,
  route,
  stops,
  pairs,
  now,
  picking,
  onPick,
}: {
  riders: SnapshotRider[];
  meId: string;
  alerts: Alert[];
  route?: LatLng[];
  stops: Stop[];
  pairs?: IntelPair[];
  now: number;
  picking?: boolean;
  onPick?: (latitude: number, longitude: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const stopMarkers = useRef(new Map<string, L.Marker>());
  const routeLine = useRef<L.Polyline | null>(null);
  const pairLayer = useRef<L.LayerGroup | null>(null);
  const [follow, setFollow] = useState(true);
  const followRef = useRef(true);
  followRef.current = follow;
  const fitted = useRef(false);
  const pickingRef = useRef(false);
  pickingRef.current = !!picking;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  // Create the map once.
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, preferCanvas: false }).setView(
      [22.6, 79],
      5,
    );
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: ATTRIBUTION,
      className: CUSTOM_TILES ? "" : "tiles-dark",
    }).addTo(m);
    m.attributionControl.setPrefix(false);
    m.on("dragstart zoomstart", (e) => {
      // Only a person's gesture stops following, not our own fitBounds.
      if ((e as L.LeafletEvent & { originalEvent?: Event }).originalEvent || e.type === "dragstart") setFollow(false);
    });
    m.on("click", (e: L.LeafletMouseEvent) => {
      if (pickingRef.current) onPickRef.current?.(e.latlng.lat, e.latlng.lng);
    });
    pairLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      markers.current.clear();
      stopMarkers.current.clear();
      routeLine.current = null;
      pairLayer.current = null;
    };
  }, []);

  // Shared route, drawn faintly.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    routeLine.current?.remove();
    routeLine.current = route?.length ? L.polyline(route, { color: "#c8ff3e", weight: 4, opacity: 0.6 }).addTo(m) : null;
  }, [route]);

  // Planned stops.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const s of stops) {
      seen.add(s.id);
      if (stopMarkers.current.has(s.id)) continue;
      const icon = L.divIcon({ className: "", html: `<div class="stop-pin">${esc(s.label)}</div>`, iconSize: [0, 0] });
      stopMarkers.current.set(s.id, L.marker([s.latitude, s.longitude], { icon, interactive: false }).addTo(m));
    }
    for (const [id, mk] of stopMarkers.current) if (!seen.has(id)) (mk.remove(), stopMarkers.current.delete(id));
  }, [stops]);

  // Distance between every pair of sharing riders, from the backend intelligence report.
  useEffect(() => {
    const group = pairLayer.current;
    if (!group) return;
    group.clearLayers();
    if (!pairs?.length) return;
    const fixes = new Map(riders.map((r) => [r.participantId, r.fix]));
    for (const p of pairs) {
      const a = fixes.get(p.from);
      const b = fixes.get(p.to);
      if (!a || !b) continue;
      L.polyline(
        [
          [a.latitude, a.longitude],
          [b.latitude, b.longitude],
        ],
        { color: "#c8ff3e", weight: 1.5, opacity: 0.55, dashArray: "3 7", interactive: false },
      ).addTo(group);
      L.marker([(a.latitude + b.latitude) / 2, (a.longitude + b.longitude) / 2], {
        icon: L.divIcon({
          className: "",
          html: `<div class="pair-tag">${Math.round(p.metres)} m</div>`,
          iconSize: [0, 0],
        }),
        interactive: false,
        keyboard: false,
      }).addTo(group);
    }
  }, [riders, pairs]);

  // Riders.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    const pts: L.LatLngExpression[] = [];
    for (const r of riders) {
      if (!r.fix) continue;
      seen.add(r.participantId);
      const ll: L.LatLngExpression = [r.fix.latitude, r.fix.longitude];
      pts.push(ll);
      const critical = alerts.some(
        (a) => a.participantId === r.participantId && !a.acknowledgedAt && (a.severity === "CRITICAL" || !!a.escalatedAt),
      );
      const me = r.participantId === meId;
      const icon = L.divIcon({ className: "", html: markerHtml(r, me, critical, now), iconSize: [0, 0] });
      const existing = markers.current.get(r.participantId);
      if (existing) {
        existing.setLatLng(ll);
        existing.setIcon(icon);
        existing.setZIndexOffset(me ? 1000 : critical ? 900 : 0);
      } else {
        markers.current.set(
          r.participantId,
          L.marker(ll, { icon, keyboard: false, zIndexOffset: me ? 1000 : 0 }).addTo(m),
        );
      }
    }
    for (const [id, mk] of markers.current) if (!seen.has(id)) (mk.remove(), markers.current.delete(id));
    if (followRef.current && pts.length) {
      if (pts.length === 1) m.setView(pts[0], fitted.current ? m.getZoom() : 15, { animate: fitted.current });
      else m.fitBounds(L.latLngBounds(pts), { padding: [70, 70], maxZoom: 16, animate: fitted.current });
      fitted.current = true;
    }
  }, [riders, alerts, meId, now]);

  const hasPositions = riders.some((r) => r.fix);
  return (
    <div className={`map-shell${picking ? " picking" : ""}`}>
      <div ref={el} className="map" />
      {!hasPositions && <div className="map-empty">Waiting for the first GPS positions</div>}
      {!follow && (
        <button className="map-btn" onClick={() => setFollow(true)} aria-label="Show the whole group">
          <Icon name="target" size={20} />
          <span>Group</span>
        </button>
      )}
    </div>
  );
}
