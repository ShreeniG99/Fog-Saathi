import { useState } from "react";
import type { Snapshot } from "../../../shared/contract.ts";
import type { Ride } from "../lib/useRide.ts";
import { CHECK_IN_TYPES, riderView } from "../lib/convoy.ts";
import { label, say } from "../lib/copy.ts";
import { ago, metres, speed } from "../lib/format.ts";
import { routeMetres } from "../../../shared/distance.ts";
import { useAwake } from "../lib/wakelock.ts";
import { Logo } from "../components/Brand.tsx";
import { Icon } from "../components/Icon.tsx";
import { RiderMap } from "../components/RiderMap.tsx";
import { ConvoyStrip } from "../components/ConvoyStrip.tsx";
import { AlertCard } from "../components/AlertCard.tsx";
import { OkOverlay } from "../components/OkOverlay.tsx";
import { HoldButton } from "../components/HoldButton.tsx";
import { DemoPanel } from "../components/DemoPanel.tsx";

function headline(snap: Snapshot, meId: string, now: number) {
  const others = snap.alerts.filter((a) => !a.acknowledgedAt && a.participantId !== meId);
  const name = (id: string) => snap.riders.find((r) => r.participantId === id)?.name ?? "Someone";
  if (snap.convoy.outage) return { tone: "critical", text: "Lost contact with the group" };
  const critical = others.find((a) => a.severity === "CRITICAL" || a.escalatedAt);
  const serious = critical ?? others.find((a) => a.severity === "WARNING");
  if (serious) return { tone: critical ? "critical" : "warn", text: `${name(serious.participantId)} needs attention` };
  if (snap.convoy.paused) return { tone: "calm", text: "Group is on a break" };
  const sharing = snap.riders.filter((r) => r.sharing);
  const fine = sharing.filter((r) => ["moving", "traffic", "paused"].includes(riderView(r, now)));
  if (sharing.length && fine.length === sharing.length)
    return { tone: "ok", text: sharing.length === 1 ? "Watching your bike" : `All ${sharing.length} bikes together` };
  if (snap.convoy.stopped && !snap.convoy.moving) return { tone: "calm", text: "Group has stopped" };
  const halted = sharing.filter((r) => r.participantId !== meId && riderView(r, now) === "stopped");
  if (halted.length === 1) return { tone: "warn", text: `${halted[0].name} has stopped` };
  if (halted.length > 1) return { tone: "warn", text: `${halted.length} bikes have stopped` };
  return { tone: "calm", text: "Watching your group" };
}

export function Live({ ride, snap }: { ride: Ride; snap: Snapshot }) {
  const me = ride.session!.participantId;
  const isOrganizer = snap.organizerId === me;
  const mine = snap.riders.find((r) => r.participantId === me);
  const serverNow = ride.serverNow();
  const awake = useAwake();
  const [menu, setMenu] = useState(false);
  const [pick, setPick] = useState<"break" | "fuel" | null>(null);
  const name = (id: string) => snap.riders.find((r) => r.participantId === id)?.name ?? "A member";
  const routeM = snap.route?.length ? routeMetres(snap.route) : undefined;
  const leftM =
    mine?.progress !== undefined && routeM !== undefined
      ? Math.max(0, routeM - mine.progress)
      : undefined;

  function placeStop(latitude: number, longitude: number) {
    if (!pick) return;
    const mode = pick;
    setPick(null);
    void ride.act("stops", {
      kind: mode === "fuel" ? "FUEL" : "BREAK",
      label: mode === "fuel" ? "Fuel stop" : "Break stop",
      latitude,
      longitude,
    });
  }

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
  const mySpeed = ride.myFix?.speed != null ? ride.myFix.speed * 3.6 : mine?.speedKph;

  return (
    <main className="live">
      <section className="map-area">
        <RiderMap
          riders={snap.riders}
          meId={me}
          alerts={snap.alerts}
          route={snap.route}
          stops={snap.stops}
          pairs={snap.intel?.pairs}
          now={serverNow}
          picking={!!pick}
          onPick={placeStop}
        />
        <header className="map-top">
          <span className="map-brand">
            <Logo size={26} />
            <span className="map-title">{snap.name}</span>
          </span>
          <span className={`conn ${ride.conn}`}>{ride.conn === "open" ? "Live" : "Reconnecting"}</span>
          <button className="pill-btn" onClick={() => setMenu((v) => !v)} aria-label="Ride menu" aria-expanded={menu}>
            <Icon name={menu ? "close" : "more"} size={18} />
          </button>
        </header>
        {isOrganizer && !snap.demo && snap.status === "ACTIVE" && (
          <div className="map-tools">
            {pick ? (
              <>
                <span className="pick-hint">
                  Tap the map to place the {pick === "fuel" ? "fuel" : "break"} stop
                </span>
                <button className="pill-btn" onClick={() => setPick(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button className="pill-btn" onClick={() => setPick("break")}>
                  Break stop
                </button>
                <button className="pill-btn" onClick={() => setPick("fuel")}>
                  Fuel stop
                </button>
              </>
            )}
          </div>
        )}
        {menu && (
          <div className="menu">
            {isOrganizer &&
              snap.stops.map((s) => (
                <button
                  key={s.id}
                  className="btn ghost"
                  onClick={() => ride.act(`stops/${s.id}/remove`)}
                >
                  Remove {s.label}
                </button>
              ))}
            {isOrganizer ? (
              <button className="btn danger" onClick={() => confirm("End the ride for everyone?") && ride.act("end")}>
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
      </section>

      <section className="sheet">
        <span className="grabber" aria-hidden="true" />

        {ride.ahead.map((s) => (
          <article key={s.key} className="ahead-card" role="alert">
            <div>
              <p className="ahead-big">{label.slowDown}</p>
              <p className="ahead-line">{say.stoppedAhead(s.rider.name, s.metres)}</p>
            </div>
            <p className="ahead-dist">
              {Math.round(s.metres / 10) * 10}
              <small>m</small>
            </p>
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

        {ride.pausedFor && (
          <button className="notice warn" onClick={ride.clearPausedFor}>
            <Icon name="alert" size={18} />
            <span>
              Location was not sent for {ago(ride.pausedFor)} while the page was hidden. Tracking is back on. Keep this page on screen.
            </span>
          </button>
        )}
        {ride.gpsIssue && !snap.demo && (
          <div className="notice">
            <Icon name="pin" size={18} />
            <span>{ride.gpsIssue}</span>
          </div>
        )}

        <div className={`status ${h.tone}`}>
          <span className="status-dot" aria-hidden="true" />
          <div>
            <h1>{h.text}</h1>
            <p>
              {snap.convoy.moving} moving · {snap.convoy.stopped} stopped
              {snap.convoy.stale ? ` · ${snap.convoy.stale} no signal` : ""}
            </p>
          </div>
        </div>

        <div className="stats four">
          <div>
            <span>Your speed</span>
            <b>{snap.demo ? speed(mine?.speedKph) : mine?.pause ? (mine.pause === "fuel" ? "Fuel" : "Break") : speed(mySpeed)}</b>
          </div>
          <div>
            <span>Distance left</span>
            <b>{metres(leftM)}</b>
          </div>
          <div>
            <span>Group spread</span>
            <b>{metres(spread)}</b>
          </div>
          <div>
            <span>Bikes</span>
            <b>{snap.riders.length}</b>
          </div>
        </div>

        <ConvoyStrip riders={snap.riders} alerts={snap.alerts} meId={me} now={serverNow} />

        {snap.demo && isOrganizer && <DemoPanel tripId={snap.tripId} token={ride.session!.token} current={snap.demo} />}

        <p className={`keep-open ${awake ? "" : "warn"}`}>
          <Icon name={awake ? "plug" : "alert"} size={16} />
          <span>{awake ? label.keepOpen : `Screen may lock. ${label.keepOpen}`}</span>
        </p>
      </section>

      {!snap.demo && (
        <nav className="action-bar">
          {mine?.pause ? (
            <button className="act resume" onClick={() => ride.pause("resume")}>
              <Icon name="play" />
              <span>{label.resume}</span>
            </button>
          ) : (
            <>
              <button className="act" onClick={() => ride.pause("break")}>
                <Icon name="break" />
                <span>{label.break}</span>
              </button>
              <button className="act" onClick={() => ride.pause("fuel")}>
                <Icon name="fuel" />
                <span>{label.fuel}</span>
              </button>
            </>
          )}
          {myHelp ? (
            <button className="act help sent" onClick={() => ride.act(`alerts/${myHelp.id}/acknowledge`)}>
              <Icon name="close" />
              <span>Cancel help</span>
            </button>
          ) : (
            <HoldButton className="act help" onConfirm={() => ride.act("help")}>
              <Icon name="help" />
              <span>Hold for {label.help}</span>
            </HoldButton>
          )}
        </nav>
      )}

      {myCheck && (
        <OkOverlay alert={myCheck} serverNow={serverNow} onOk={() => ride.act(`alerts/${myCheck.id}/acknowledge`)} />
      )}
    </main>
  );
}
