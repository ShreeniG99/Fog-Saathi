import { useState } from "react";
import type { Snapshot } from "../../../shared/contract.ts";
import type { Ride } from "../lib/useRide.ts";
import { CHECK_IN_TYPES, riderView } from "../lib/convoy.ts";
import { label, say, useLang } from "../lib/i18n.ts";
import { ago, metres, speed } from "../lib/format.ts";
import { useAwake } from "../lib/wakelock.ts";
import { Brand, LangToggle } from "../components/Brand.tsx";
import { ConvoyStrip } from "../components/ConvoyStrip.tsx";
import { AlertCard } from "../components/AlertCard.tsx";
import { OkOverlay } from "../components/OkOverlay.tsx";
import { HoldButton } from "../components/HoldButton.tsx";
import { DemoPanel } from "../components/DemoPanel.tsx";

function headline(snap: Snapshot, meId: string, now: number) {
  const others = snap.alerts.filter((a) => !a.acknowledgedAt && a.participantId !== meId);
  const name = (id: string) => snap.riders.find((r) => r.participantId === id)?.name ?? "Someone";
  if (snap.convoy.outage) return { tone: "critical", text: "Lost contact with the whole group" };
  const critical = others.find((a) => a.severity === "CRITICAL" || a.escalatedAt);
  const serious = critical ?? others.find((a) => a.severity === "WARNING");
  if (serious) return { tone: critical ? "critical" : "warn", text: `${name(serious.participantId)} needs attention` };
  if (snap.convoy.paused) return { tone: "calm", text: "Group is on a break" };
  const sharing = snap.riders.filter((r) => r.sharing);
  const fine = sharing.filter((r) => ["moving", "traffic", "paused"].includes(riderView(r, now)));
  if (sharing.length && fine.length === sharing.length)
    return { tone: "ok", text: sharing.length === 1 ? "Watching your car" : `All ${sharing.length} cars together` };
  if (snap.convoy.stopped && !snap.convoy.moving) return { tone: "calm", text: "Group has stopped" };
  return { tone: "calm", text: "Watching your group" };
}

export function Live({ ride, snap }: { ride: Ride; snap: Snapshot }) {
  const lang = useLang();
  const me = ride.session!.participantId;
  const isOrganizer = snap.organizerId === me;
  const mine = snap.riders.find((r) => r.participantId === me);
  const serverNow = ride.serverNow();
  const awake = useAwake();
  const [menu, setMenu] = useState(false);
  const name = (id: string) => snap.riders.find((r) => r.participantId === id)?.name ?? "A member";

  const myCheck = snap.alerts.find(
    (a) => a.participantId === me && !a.acknowledgedAt && CHECK_IN_TYPES.includes(a.type),
  );
  const myHelp = snap.alerts.find((a) => a.participantId === me && a.type === "HELP" && !a.acknowledgedAt);
  const visibleAlerts = snap.alerts
    .filter((a) => a.participantId !== me || a.type === "GROUP_OUTAGE")
    .filter((a) => !a.acknowledgedAt || serverNow - a.acknowledgedAt < 30_000)
    .sort((a, b) => (b.severity === "CRITICAL" ? 1 : 0) - (a.severity === "CRITICAL" ? 1 : 0));
  const h = headline(snap, me, serverNow);
  const spread = snap.intel?.spreadM ?? snap.convoy.spread;

  return (
    <main className="page live">
      <header className="topbar">
        <Brand />
        <span className={`conn ${ride.conn}`} title={ride.conn === "open" ? "Live" : "Reconnecting"}>
          {ride.conn === "open" ? "Live" : "Reconnecting…"}
        </span>
        <LangToggle />
        <button className="chip-btn" onClick={() => setMenu((v) => !v)} aria-label="Ride menu">
          ⋯
        </button>
      </header>

      {menu && (
        <div className="menu card">
          {isOrganizer ? (
            <button
              className="btn danger"
              onClick={() => confirm("End the ride for everyone?") && ride.act("end")}
            >
              End ride for everyone
            </button>
          ) : (
            <button className="btn danger" onClick={() => confirm("Leave this ride?") && ride.leave()}>
              Leave ride
            </button>
          )}
          {!snap.demo && (
            <button className="btn ghost" onClick={() => confirm("Stop sharing your location?") && ride.stopSharing()}>
              Stop sharing my location
            </button>
          )}
        </div>
      )}

      <div className={`keep-open ${awake ? "" : "warn"}`}>
        {awake ? "🔌 " : "⚠ Screen may lock · "}
        {label.keepOpen(lang)}
      </div>

      {ride.pausedFor && (
        <button className="banner warn" onClick={ride.clearPausedFor}>
          Tracking was paused for {ago(ride.pausedFor)} while FogSaathi was hidden. Keep this page on
          screen. <u>OK</u>
        </button>
      )}
      {ride.gpsIssue && !snap.demo && <div className="banner muted-banner">📍 {ride.gpsIssue}</div>}

      {ride.ahead.map((s) => (
        <article key={s.key} className="ahead-card" role="alert">
          <p className="ahead-big">{label.slowDown(lang)}</p>
          <p className="ahead-line">{say.stoppedAhead(s.rider.name, s.metres, lang)}</p>
          <p className="ahead-dist">{metres(s.metres)}</p>
        </article>
      ))}

      {visibleAlerts.map((a) => (
        <AlertCard
          key={a.id}
          alert={a}
          name={a.type === "GROUP_OUTAGE" ? "the group" : name(a.participantId)}
          serverNow={serverNow}
          sms={snap.emergencyEvents.filter((e) => e.alertId === a.id).at(-1)}
          canAck={a.type === "GROUP_OUTAGE" && isOrganizer}
          onAck={() => ride.act(`alerts/${a.id}/acknowledge`)}
        />
      ))}

      <section className={`headline ${h.tone}`}>
        <h1>{h.text}</h1>
        <p>
          {snap.convoy.moving} moving · {snap.convoy.stopped} stopped
          {snap.convoy.stale ? ` · ${snap.convoy.stale} no signal` : ""}
          {spread !== undefined ? ` · spread ${metres(spread)}` : ""}
        </p>
      </section>

      <ConvoyStrip riders={snap.riders} alerts={snap.alerts} meId={me} now={serverNow} />

      {snap.demo && isOrganizer && <DemoPanel tripId={snap.tripId} token={ride.session!.token} current={snap.demo} />}

      {!snap.demo && mine && (
        <section className="me card">
          <span>You</span>
          <b>{mine.pause ? (mine.pause === "fuel" ? "Fuel stop" : "On a break") : speed(ride.myFix?.speed != null ? ride.myFix.speed * 3.6 : mine.speedKph)}</b>
          <span className="muted">GPS ±{Math.round(ride.myFix?.accuracy ?? mine.fix?.accuracy ?? 0)} m</span>
        </section>
      )}

      {!snap.demo && (
        <nav className="action-bar">
          {mine?.pause ? (
            <button className="act resume" onClick={() => ride.pause("resume")}>
              ▶ {label.resume(lang)}
            </button>
          ) : (
            <>
              <button className="act" onClick={() => ride.pause("break")}>
                ☕ {label.break(lang)}
              </button>
              <button className="act" onClick={() => ride.pause("fuel")}>
                ⛽ {label.fuel(lang)}
              </button>
            </>
          )}
          {myHelp ? (
            <button className="act help sent" onClick={() => ride.act(`alerts/${myHelp.id}/acknowledge`)}>
              Help sent · Cancel
            </button>
          ) : (
            <HoldButton className="act help" onConfirm={() => ride.act("help")}>
              🆘 Hold for {label.help(lang)}
            </HoldButton>
          )}
        </nav>
      )}

      {myCheck && (
        <OkOverlay
          alert={myCheck}
          serverNow={serverNow}
          onOk={() => ride.act(`alerts/${myCheck.id}/acknowledge`)}
        />
      )}
    </main>
  );
}
