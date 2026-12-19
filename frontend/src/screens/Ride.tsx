import { useEffect } from "react";
import { useRide } from "../lib/useRide.ts";
import { navigate } from "../lib/router.ts";
import { Brand } from "../components/Brand.tsx";
import { Lobby } from "./Lobby.tsx";
import { Live } from "./Live.tsx";
import { Ended } from "./Ended.tsx";
import { StartGate } from "./StartGate.tsx";

export function RideScreen({ tripId }: { tripId: string }) {
  const ride = useRide(tripId);
  const { session, snap, fatal, notice, clearNotice } = ride;

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(clearNotice, 5000);
    return () => clearTimeout(t);
  }, [notice, clearNotice]);

  if (!session || fatal) {
    return (
      <main className="page">
        <header className="topbar">
          <Brand />
        </header>
        <section className="card center">
          <h1>{session ? "This ride is closed" : "This ride isn't on this phone"}</h1>
          <p className="muted">
            {fatal ?? "Open the invite link you were sent to join this ride on this phone."}
          </p>
          <button className="btn primary" onClick={() => navigate("/")}>
            Go to FogSaathi
          </button>
        </section>
      </main>
    );
  }

  if (!snap) {
    return (
      <main className="page">
        <header className="topbar">
          <Brand />
        </header>
        <section className="card center">
          <p className="muted">Connecting to your ride…</p>
        </section>
      </main>
    );
  }

  return (
    <>
      {snap.status === "CREATED" && <Lobby ride={ride} snap={snap} />}
      {snap.status === "ACTIVE" && (ride.tracking ? <Live ride={ride} snap={snap} /> : <StartGate ride={ride} snap={snap} />)}
      {snap.status === "COMPLETED" && <Ended snap={snap} />}
      {notice && (
        <div className="toast" role="status" onClick={clearNotice}>
          {notice}
        </div>
      )}
    </>
  );
}
