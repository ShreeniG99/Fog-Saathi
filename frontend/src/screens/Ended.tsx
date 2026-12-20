import type { Snapshot } from "../../../shared/contract.ts";
import { navigate } from "../lib/router.ts";
import { forgetSession } from "../lib/session.ts";
import { ago } from "../lib/format.ts";
import { Brand } from "../components/Brand.tsx";

export function Ended({ snap }: { snap: Snapshot }) {
  const duration =
    snap.startedAt && snap.completedAt ? ago((snap.completedAt - snap.startedAt) * 1000) : undefined;
  const handled = snap.resolvedAlerts.length;
  return (
    <main className="page">
      <header className="topbar">
        <Brand />
      </header>
      <section className="card center ended">
        <p className="eyebrow">Ride ended</p>
        <h1>{snap.name}</h1>
        <div className="stats">
          {duration && (
            <div>
              <b>{duration}</b>
              <span>on the road</span>
            </div>
          )}
          <div>
            <b>{snap.riders.length}</b>
            <span>{snap.riders.length === 1 ? "bike" : "bikes"}</span>
          </div>
          <div>
            <b>{handled}</b>
            <span>{handled === 1 ? "alert handled" : "alerts handled"}</span>
          </div>
        </div>
        <p className="muted">Location sharing has stopped for everyone and the invite link is closed.</p>
        <button
          className="btn primary big"
          onClick={() => {
            forgetSession(snap.tripId);
            navigate("/");
          }}
        >
          Start a new ride
        </button>
      </section>
    </main>
  );
}
