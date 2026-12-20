import { useState } from "react";
import type { DemoMode } from "../../../shared/contract.ts";
import { api } from "../lib/api.ts";

const scenes: { mode: DemoMode; label: string }[] = [
  { mode: "ride", label: "All moving" },
  { mode: "stop", label: "Ravi stops" },
  { mode: "ack", label: "Ravi taps I'm OK" },
  { mode: "lost", label: "Ravi loses signal" },
  { mode: "lag", label: "Ravi falls behind" },
  { mode: "traffic", label: "Ravi in traffic" },
  { mode: "crash", label: "Possible crash" },
  { mode: "skid", label: "Possible skid" },
  { mode: "help", label: "Ravi asks for help" },
  { mode: "deviation", label: "Ravi leaves route" },
  { mode: "break", label: "Group break" },
  { mode: "outage", label: "Everyone offline" },
];

/** Drives the simulated three-bike ride for testing and the demo video. */
export function DemoPanel({ tripId, token, current }: { tripId: string; token: string; current?: DemoMode }) {
  const [open, setOpen] = useState(true);
  const [error, setError] = useState<string>();
  async function run(mode: DemoMode) {
    setError(undefined);
    try {
      await api.simulate(tripId, token, mode);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="card demo-panel">
      <button className="demo-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        Demo scenarios {open ? "(hide)" : "(show)"}
      </button>
      {open && (
        <>
          <div className="scene-grid">
            {scenes.map((s) => (
              <button
                key={s.mode}
                className={`btn small ${current === s.mode ? "primary" : "ghost"}`}
                onClick={() => run(s.mode)}
              >
                {s.label}
              </button>
            ))}
          </div>
          {error && <p className="error">{error}</p>}
          <p className="fine">You are Nikhil. Ravi and Surya are simulated bikes on a sample road.</p>
        </>
      )}
    </section>
  );
}
