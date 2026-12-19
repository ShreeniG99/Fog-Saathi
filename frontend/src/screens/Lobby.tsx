import { useEffect, useState } from "react";
import type { Snapshot } from "../../../shared/contract.ts";
import type { Ride } from "../lib/useRide.ts";
import { getLang, say } from "../lib/i18n.ts";
import { requestLocation } from "../lib/tracker.ts";
import { announce, hasVoiceFor, unlockAudio } from "../lib/voice.ts";
import { keepAwake, useAwake, wakeLockSupported } from "../lib/wakelock.ts";
import { initials } from "../lib/format.ts";
import { Brand, LangToggle } from "../components/Brand.tsx";
import { ShareCard } from "../components/ShareCard.tsx";

type Check = "todo" | "ok" | "fail";

function useCharging() {
  const [charging, setCharging] = useState<boolean>();
  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ charging: boolean; addEventListener: (e: string, f: () => void) => void }>;
    };
    if (!nav.getBattery) return;
    nav.getBattery().then((b) => {
      setCharging(b.charging);
      b.addEventListener("chargingchange", () => setCharging(b.charging));
    });
  }, []);
  return charging;
}

export function Lobby({ ride, snap }: { ride: Ride; snap: Snapshot }) {
  const me = ride.session!.participantId;
  const isOrganizer = snap.organizerId === me;
  const mine = snap.riders.find((r) => r.participantId === me);
  const [location, setLocation] = useState<Check>("todo");
  const [sound, setSound] = useState<Check>("todo");
  const awake = useAwake();
  const charging = useCharging();
  const readyCount = snap.riders.filter((r) => r.ready).length;

  async function allowLocation() {
    const r = await requestLocation();
    setLocation(r === "granted" ? "ok" : "fail");
  }

  function testSound() {
    unlockAudio();
    announce(say.soundCheck(getLang()), getLang(), "info");
    setSound("ok");
  }

  return (
    <main className="page">
      <header className="topbar">
        <Brand />
        <LangToggle />
      </header>

      <section className="ride-title">
        <p className="eyebrow">Lobby · waiting to start</p>
        <h1>{snap.name}</h1>
        {snap.destination && <p className="muted">to {snap.destination}</p>}
      </section>

      {snap.inviteCode && <ShareCard inviteCode={snap.inviteCode} rideName={snap.name} />}

      <section className="card">
        <h2>Get this phone ready</h2>
        <ul className="checklist">
          <li className={location}>
            <span className="tick" aria-hidden="true" />
            <div>
              <b>Location</b>
              <p className="muted">
                {location === "fail"
                  ? "Blocked. Allow location for this site in browser settings, then try again."
                  : "Shared with your group only during the ride."}
              </p>
            </div>
            {location !== "ok" && (
              <button className="btn small" onClick={allowLocation}>
                Allow
              </button>
            )}
          </li>
          <li className={sound}>
            <span className="tick" aria-hidden="true" />
            <div>
              <b>Sound</b>
              <p className="muted">
                Turn the volume up. Alerts are spoken out loud
                {sound === "ok" && !hasVoiceFor(getLang()) ? " (no voice for this language on this phone, using default)" : ""}.
              </p>
            </div>
            <button className="btn small" onClick={testSound}>
              {sound === "ok" ? "Again" : "Test"}
            </button>
          </li>
          <li className={awake ? "ok" : wakeLockSupported ? "todo" : "fail"}>
            <span className="tick" aria-hidden="true" />
            <div>
              <b>Screen stays on</b>
              <p className="muted">
                {wakeLockSupported
                  ? "Tracking stops if the screen locks or you switch apps."
                  : "This browser can't keep the screen on. Set screen timeout to the longest option."}
              </p>
            </div>
            {wakeLockSupported && !awake && (
              <button className="btn small" onClick={() => void keepAwake()}>
                Turn on
              </button>
            )}
          </li>
          <li className={charging ? "ok" : "todo"}>
            <span className="tick" aria-hidden="true" />
            <div>
              <b>Charger</b>
              <p className="muted">
                {charging ? "Charging. Good." : "Plug the phone into the car charger before you leave."}
              </p>
            </div>
          </li>
        </ul>
        <button
          className={`btn big ${mine?.ready ? "ghost" : "primary"}`}
          onClick={() => ride.act("ready", { ready: !mine?.ready })}
        >
          {mine?.ready ? "✓ Ready — tap to undo" : "I'm ready"}
        </button>
      </section>

      <section className="card">
        <h2>
          Group <span className="muted">· {readyCount} of {snap.riders.length} ready</span>
        </h2>
        <ul className="members">
          {snap.riders.map((r) => (
            <li key={r.participantId}>
              <span className="avatar">{initials(r.name)}</span>
              <span className="grow">
                {r.name}
                {r.participantId === me && <span className="muted"> (you)</span>}
                {r.role === "ORGANIZER" && <span className="tag">Organizer</span>}
              </span>
              <span className={r.ready ? "status ok" : "status"}>{r.ready ? "Ready" : "Not ready"}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="sticky-actions">
        {isOrganizer ? (
          <>
            <button className="btn primary big" onClick={() => ride.act("start")}>
              Start ride{readyCount < snap.riders.length ? ` (${readyCount}/${snap.riders.length} ready)` : ""}
            </button>
          </>
        ) : (
          <>
            <p className="waiting">Waiting for the organizer to start the ride…</p>
            <button
              className="link-btn danger"
              onClick={() => confirm("Leave this ride?") && ride.leave()}
            >
              Leave ride
            </button>
          </>
        )}
      </div>
    </main>
  );
}
