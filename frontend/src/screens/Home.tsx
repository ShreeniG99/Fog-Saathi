import { useState, type FormEvent } from "react";
import { api } from "../lib/api.ts";
import { navigate } from "../lib/router.ts";
import { saveSession } from "../lib/session.ts";
import { Brand, LangToggle } from "../components/Brand.tsx";
import { ContactField, contactPayload, type ContactValue } from "../components/ContactField.tsx";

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
        <LangToggle />
      </header>

      <section className="hero">
        <h1>
          Lost in fog? <span className="amber">Not your family.</span>
        </h1>
        <p className="lede">
          FogSaathi watches your group of cars so drivers don't have to. It stays silent until
          someone stops, falls behind or goes quiet — then it speaks.
        </p>
        <ol className="steps">
          <li>
            <span><b>Share one link</b> on WhatsApp</span>
          </li>
          <li>
            <span><b>Everyone taps Start</b> — no app, no account</span>
          </li>
          <li>
            <span><b>Hear a warning</b> if a car stops ahead</span>
          </li>
        </ol>
      </section>

      <form className="card form" onSubmit={create}>
        <h2>Start a ride</h2>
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
          <span>Going to (optional)</span>
          <input
            maxLength={80}
            placeholder="Agra"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
        </label>
        <ContactField value={contact} onChange={setContact} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" disabled={!!busy}>
          {busy === "create" ? "Creating…" : "Create ride & get link"}
        </button>
      </form>

      <div className="demo-cta">
        <button className="btn ghost" onClick={demo} disabled={!!busy}>
          {busy === "demo" ? "Starting demo…" : "▶ Try a demo ride with 3 cars"}
        </button>
      </div>

      <footer className="fine">
        Passengers hold the phone — never the driver. Keep the page open and the phone on charge.
      </footer>
    </main>
  );
}
