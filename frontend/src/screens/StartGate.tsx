import type { Snapshot } from "../../../shared/contract.ts";
import type { Ride } from "../lib/useRide.ts";
import { label } from "../lib/copy.ts";
import { Brand } from "../components/Brand.tsx";
import { Icon } from "../components/Icon.tsx";

/**
 * Browsers allow sound, screen-on and location only after a tap. This one big button
 * unlocks all three. It shows when the ride starts and after every page reload.
 */
export function StartGate({ ride, snap }: { ride: Ride; snap: Snapshot }) {
  return (
    <main className="page gate">
      <header className="topbar">
        <Brand />
      </header>
      <section className="gate-body">
        <p className="kicker">{snap.demo ? "Demo ride" : "Your ride has started"}</p>
        <h1>{snap.name}</h1>
        <p className="muted">{snap.riders.length} bikes in this group</p>
        <button className="start-btn" onClick={ride.begin}>
          <span className="start-ring" aria-hidden="true" />
          <span className="start-label">Start</span>
        </button>
        <ul className="gate-notes">
          <li>
            <Icon name="volume" />
            <span>Turn the volume up. Alerts are spoken.</span>
          </li>
          <li>
            <Icon name="plug" />
            <span>{label.keepOpen}</span>
          </li>
          <li>
            <Icon name="users" />
            <span>A passenger holds the phone, not the driver.</span>
          </li>
        </ul>
      </section>
    </main>
  );
}
