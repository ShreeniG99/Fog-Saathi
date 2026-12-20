import { useState, type FormEvent } from "react";
import { api } from "../lib/api.ts";
import { navigate } from "../lib/router.ts";
import { saveSession } from "../lib/session.ts";
import { Brand } from "../components/Brand.tsx";
import { Icon } from "../components/Icon.tsx";
import { ContactField, contactPayload, type ContactValue } from "../components/ContactField.tsx";

/** A quiet illustration: three cars on a road in the fog, one of them flagged. */
function ConvoyArt() {
  return (
    <svg className="hero-art" viewBox="0 0 340 180" aria-hidden="true">
      <defs>
        <linearGradient id="fog" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#0a0a0a" stopOpacity="0" />
          <stop offset="1" stopColor="#0a0a0a" stopOpacity="1" />
        </linearGradient>
      </defs>
      <path d="M-10 150 C 80 140, 120 60, 200 50 S 330 30, 360 10" stroke="#1f1f1f" strokeWidth="34" fill="none" strokeLinecap="round" />
      <path d="M-10 150 C 80 140, 120 60, 200 50 S 330 30, 360 10" stroke="#3a3a3a" strokeWidth="2" strokeDasharray="10 12" fill="none" />
      <circle cx="58" cy="140" r="9" fill="#0a0a0a" stroke="var(--neon)" strokeWidth="3" />
      <circle cx="146" cy="86" r="9" fill="#0a0a0a" stroke="var(--neon)" strokeWidth="3" />
      <circle cx="262" cy="36" r="22" fill="var(--neon)" opacity="0.15">
        <animate attributeName="r" values="12;26;12" dur="2.4s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.35;0;0.35" dur="2.4s" repeatCount="indefinite" />
      </circle>
      <circle cx="262" cy="36" r="10" fill="var(--neon)" />
      <g transform="translate(176 0)">
        <rect x="0" y="62" width="128" height="30" rx="15" fill="#151515" stroke="#2a2a2a" />
        <text x="14" y="82" fill="var(--neon)" fontSize="12" fontFamily="Space Grotesk, sans-serif" fontWeight="700">Ravi stopped 400 m</text>
      </g>
      <rect x="0" y="120" width="340" height="60" fill="url(#fog)" />
    </svg>
  );
}

export function Home() {
  const [tripName, setTripName] = useState("");
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [contact, setContact] = useState<ContactValue>({ contact: "", consent: false });
  const [busy, setBusy] = useState<"create" | "demo">();
  const [error, setError] = useState<string>();

  async function create(e: FormEvent) {
    e.preventDefault();
    const c = contactPayload(contact);
    if (typeof c === "string") return setError(c);
    setBusy("create");
    setError(undefined);
    try {
      const s = await api.createTrip({
        tripName: tripName.trim(),
        organizerName: name.trim(),
        destination: destination.trim() || undefined,
        ...c,
      });
      saveSession({ ...s, name: name.trim() });
      navigate(`/ride/${s.tripId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(undefined);
    }
  }

  async function demo() {
    setBusy("demo");
    setError(undefined);
    try {
      const s = await api.createDemo();
      saveSession({ ...s, name: "Nikhil" });
      navigate(`/ride/${s.tripId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(undefined);
    }
  }

  return (
    <main className="page home">
      <header className="topbar">
        <Brand />
      </header>

      <section className="hero">
        <p className="kicker">Group safety for foggy roads</p>
        <h1>
          Drive together.
          <br />
          <span className="neon">Even when you can't see.</span>
        </h1>
        <p className="lede">
          FogSaathi watches every bike in your group and stays silent until one of you stops, falls
          behind or goes quiet. Then it speaks up.
        </p>
        <ConvoyArt />
        <ul className="facts">
          <li>
            <b>1 link</b>
            <span>Share on WhatsApp</span>
          </li>
          <li>
            <b>0 apps</b>
            <span>Works in the browser</span>
          </li>
          <li>
            <b>Voice</b>
            <span>Spoken alerts</span>
          </li>
        </ul>
      </section>

      <form className="card form" onSubmit={create}>
        <div className="card-head">
          <h2>Start a ride</h2>
          <span className="muted small">Takes 20 seconds</span>
        </div>
        <label>
          <span>Ride name</span>
          <input
            required
            maxLength={60}
            placeholder="Delhi to Agra, Sunday"
            value={tripName}
            onChange={(e) => setTripName(e.target.value)}
          />
        </label>
        <label>
          <span>Your name</span>
          <input
            required
            maxLength={28}
            autoComplete="given-name"
            placeholder="Nikhil"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          <span>Destination (optional)</span>
          <input maxLength={80} placeholder="Agra" value={destination} onChange={(e) => setDestination(e.target.value)} />
        </label>
        <ContactField value={contact} onChange={setContact} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary big" disabled={!!busy}>
          <span>{busy === "create" ? "Creating" : "Create ride and get link"}</span>
          <Icon name="arrow" />
        </button>
      </form>

      <button className="demo-row" onClick={demo} disabled={!!busy}>
        <span className="demo-play">
          <Icon name="play" size={18} />
        </span>
        <span className="grow">
          <b>{busy === "demo" ? "Starting demo" : "Watch a demo ride"}</b>
          <span className="muted small">Three simulated bikes on a real road</span>
        </span>
        <Icon name="arrow" />
      </button>

      <footer className="fine center-text">
        A passenger holds the phone, never the driver. Keep the page open and the phone on charge.
      </footer>
    </main>
  );
}
