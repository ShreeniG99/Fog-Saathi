import type { Snapshot } from "../../../shared/contract.ts";
import type { Ride } from "../lib/useRide.ts";
import { label, useLang } from "../lib/i18n.ts";
import { Brand, LangToggle } from "../components/Brand.tsx";

/**
 * Browsers allow sound, screen-on and location only after a tap. This one big button
 * unlocks all three. It shows when the ride starts and after every page reload.
 */
export function StartGate({ ride, snap }: { ride: Ride; snap: Snapshot }) {
  const lang = useLang();
  return (
    <main className="page gate">
      <header className="topbar">
        <Brand />
        <LangToggle />
      </header>
      <section className="gate-body">
        <p className="eyebrow">{snap.demo ? "Demo ride" : "The ride has started"}</p>
        <h1>{snap.name}</h1>
        <button className="start-btn" onClick={ride.begin}>
          <span>Start</span>
          <small>FogSaathi</small>
        </button>
        <ul className="gate-notes">
          <li>🔊 Volume up — alerts are spoken</li>
          <li>🔌 {label.keepOpen(lang)}</li>
          <li>🧑‍🤝‍🧑 A passenger holds the phone, not the driver</li>
        </ul>
      </section>
    </main>
  );
}
