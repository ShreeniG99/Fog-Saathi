import type { Alert, SnapshotRider } from "../../../shared/contract.ts";
import { orderConvoy, riderView, type RiderView } from "../lib/convoy.ts";
import { ago, initials, metres, speed } from "../lib/format.ts";

const viewText = (r: SnapshotRider, v: RiderView, now: number) => {
  switch (v) {
    case "moving":
      return speed(r.speedKph);
    case "traffic":
      return `In traffic · ${speed(r.speedKph)}`;
    case "stopped":
      return r.stoppedSince ? `Stopped · ${ago(now - r.stoppedSince)}` : "Stopped";
    case "paused":
      return r.pause === "fuel"
        ? "Fuel stop"
        : r.pause === "break"
          ? "On a break"
          : r.venue
            ? `${r.venue.kind === "fuel" ? "At fuel station" : "Near break spot"} · ${r.venue.name}`
            : "On a break";
    case "lost":
      return `Lost contact${r.lastHeartbeatAt ? ` · ${ago(now - r.lastHeartbeatAt)} ago` : ""}`;
    case "stale":
      return r.fix ? `Weak GPS · ${ago(now - r.fix.timestamp)} old` : "Waiting for GPS";
    case "waiting":
      return "Hasn't tapped Start";
  }
};

/**
 * The group as a road, front car at the top. Each link shows the gap to the car behind.
 * This answers the fog question directly: who is ahead, who is behind, and how far.
 */
export function ConvoyStrip({
  riders,
  alerts,
  meId,
  now,
}: {
  riders: SnapshotRider[];
  alerts: Alert[];
  meId: string;
  now: number;
}) {
  const { rows, approximate } = orderConvoy(riders, now);
  return (
    <section className="convoy" aria-label="Your group, front to back">
      <div className="convoy-head">
        <span>Front</span>
        {approximate && <span className="fine">Gaps are straight-line estimates</span>}
      </div>
      <ol>
        {rows.map(({ rider: r, gapToNextM }, i) => {
          const v = riderView(r, now);
          const alert = alerts.find((a) => a.participantId === r.participantId && !a.acknowledgedAt);
          const tone = alert && (alert.severity === "CRITICAL" || alert.escalatedAt) ? "critical" : v;
          const hasGap = gapToNextM !== undefined && i + 1 < rows.length;
          return (
            <li key={r.participantId} className={`car ${tone}`}>
              <div className="car-row">
                <span className="avatar">{initials(r.name)}</span>
                <span className="car-name">
                  {r.name}
                  {r.participantId === meId && <span className="you">You</span>}
                </span>
                <span className="car-state">
                  {viewText(r, v, now)}
                  {r.fix && r.sharing && !r.signalLost && (
                    <small className="gps-acc">GPS ±{Math.round(r.fix.accuracy)} m</small>
                  )}
                </span>
              </div>
              {hasGap && (
                <div className={`gap ${gapToNextM! > 1000 ? "wide" : ""}`}>
                  <span>{metres(gapToNextM)}</span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="convoy-head">
        <span>Back</span>
      </div>
    </section>
  );
}
