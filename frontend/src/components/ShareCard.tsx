import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { inviteLink } from "../lib/session.ts";

export function ShareCard({ inviteCode, rideName }: { inviteCode: string; rideName: string }) {
  const link = inviteLink(inviteCode);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const message = `Join our FogSaathi ride "${rideName}" so we can look out for each other in the fog. Open this, enter your name, and tap Start when we leave: ${link}`;

  const qr = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(link);
    q.make();
    return q.createDataURL(6, 12);
  }, [link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copy this link", link);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "FogSaathi ride", text: message });
    } catch {
      /* cancelled */
    }
  }

  return (
    <section className="card share">
      <h2>Invite your group</h2>
      <p className="muted">Send this link to one person in each car — a passenger, not the driver.</p>
      <a
        className="btn whatsapp big"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
      >
        Share on WhatsApp
      </a>
      <div className="row">
        {"share" in navigator && (
          <button className="btn ghost" onClick={share}>
            More apps…
          </button>
        )}
        <button className="btn ghost" onClick={copy}>
          {copied ? "Copied ✓" : "Copy link"}
        </button>
        <button className="btn ghost" onClick={() => setShowQr((v) => !v)}>
          {showQr ? "Hide QR" : "Show QR"}
        </button>
      </div>
      {showQr && (
        <div className="qr">
          <img src={qr} alt="QR code for the invite link" width={220} height={220} />
          <p className="fine">Scan from another phone to join.</p>
        </div>
      )}
    </section>
  );
}
