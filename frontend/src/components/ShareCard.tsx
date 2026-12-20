import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { inviteLink } from "../lib/session.ts";
import { Icon } from "./Icon.tsx";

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
      <p className="muted">Send this link to one passenger on each bike. Never the driver.</p>
      <a
        className="btn primary big"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
      >
        <Icon name="chat" />
        <span>Share on WhatsApp</span>
      </a>
      <div className="row">
        {"share" in navigator && (
          <button className="btn ghost" onClick={share}>
            <Icon name="share" size={18} /> More
          </button>
        )}
        <button className="btn ghost" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={18} /> {copied ? "Copied" : "Copy"}
        </button>
        <button className="btn ghost" onClick={() => setShowQr((v) => !v)}>
          <Icon name="qr" size={18} /> {showQr ? "Hide" : "QR"}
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
