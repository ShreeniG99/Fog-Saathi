import { useEffect, useState, type FormEvent } from "react";
import type { InvitePreview } from "../../../shared/contract.ts";
import { api } from "../lib/api.ts";
import { navigate } from "../lib/router.ts";
import { saveSession } from "../lib/session.ts";
import { Brand, LangToggle } from "../components/Brand.tsx";
import { ContactField, contactPayload, type ContactValue } from "../components/ContactField.tsx";

export function Join({ code }: { code: string }) {
  const [preview, setPreview] = useState<InvitePreview>();
  const [loadError, setLoadError] = useState<string>();
  const [name, setName] = useState("");
  const [contact, setContact] = useState<ContactValue>({ contact: "", consent: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.previewInvite(code).then(setPreview, (e: Error) => setLoadError(e.message));
  }, [code]);

  async function join(e: FormEvent) {
    e.preventDefault();
    const c = contactPayload(contact);
    if (typeof c === "string") return setError(c);
    setBusy(true);
    setError(undefined);
    try {
      const s = await api.join(code, { name: name.trim(), ...c });
      saveSession({ ...s, name: name.trim() });
      navigate(`/ride/${s.tripId}`, true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <header className="topbar">
        <Brand />
        <LangToggle />
      </header>

      {loadError ? (
        <section className="card center">
          <h1>Invite not valid</h1>
          <p className="muted">{loadError}</p>
          <p className="muted">Ask the organizer to share the link again.</p>
          <button className="btn ghost" onClick={() => navigate("/")}>
            Go to FogSaathi
          </button>
        </section>
      ) : !preview ? (
        <section className="card center">
          <p className="muted">Opening invite…</p>
        </section>
      ) : (
        <>
          <section className="invite">
            <p className="eyebrow">{preview.organizer} invited you to</p>
            <h1>{preview.name}</h1>
            <p className="muted">
              {preview.count} {preview.count === 1 ? "member" : "members"}
              {preview.active ? " · ride in progress" : " · waiting to start"}
            </p>
          </section>
          <form className="card form" onSubmit={join}>
            <label>
              <span>Your name, as the group knows you</span>
              <input
                required
                autoFocus
                maxLength={28}
                autoComplete="given-name"
                placeholder="Ravi"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <ContactField value={contact} onChange={setContact} />
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn primary big" disabled={busy}>
              {busy ? "Joining…" : "Join ride"}
            </button>
            <p className="fine">
              No app or account needed. Your location is shared only with this group, and only
              while the ride is on.
            </p>
          </form>
        </>
      )}
    </main>
  );
}
