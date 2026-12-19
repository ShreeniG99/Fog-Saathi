import { ESCALATION_MS, type Alert } from "../../../shared/contract.ts";
import { label, useLang } from "../lib/i18n.ts";

const reason: Record<string, string> = {
  UNEXPECTED_STOP: "You've been stopped for a while.",
  SIGNAL_LOST: "Your phone lost contact for a while.",
  POSSIBLE_CRASH: "Your phone felt a hard jolt.",
  POSSIBLE_SKID: "Your phone felt a sudden swerve.",
  POSSIBLE_INCIDENT: "Your group may need to know you're safe.",
};

/**
 * Full-screen check-in for the affected rider: one huge button, a draining ring, and a line
 * that says exactly who will be told if nobody taps.
 */
export function OkOverlay({
  alert,
  serverNow,
  onOk,
}: {
  alert: Alert;
  serverNow: number;
  onOk: () => void;
}) {
  const lang = useLang();
  const left = Math.max(0, alert.at + ESCALATION_MS - serverNow);
  const secs = Math.ceil(left / 1000);
  const fraction = left / ESCALATION_MS;
  const escalated = !!alert.escalatedAt || left === 0;
  const R = 54;
  const C = 2 * Math.PI * R;
  return (
    <div className={`overlay ok-overlay ${escalated ? "escalated" : ""}`} role="alertdialog" aria-modal="true" aria-labelledby="ok-title">
      <h1 id="ok-title">{lang === "hi" ? "क्या आप ठीक हैं?" : "Are you OK?"}</h1>
      <p className="reason">{reason[alert.type] ?? ""}</p>
      <div className="ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={R} className="ring-track" />
          <circle
            cx="60"
            cy="60"
            r={R}
            className="ring-fill"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - fraction)}
          />
        </svg>
        <span className="ring-num">{escalated ? "!" : secs}</span>
      </div>
      <button className="ok-btn" onClick={onOk} autoFocus>
        {label.imOk(lang)}
      </button>
      <p className="consequence">
        {escalated
          ? alert.notification === "SIMULATED"
            ? "Your group has been told and your family contact is getting an SMS. Tap if you're OK."
            : "Your group has been told. Tap if you're OK."
          : `If you don't tap in ${secs}s, your whole group will be alerted and your family contact (if added) gets an SMS with your last location.`}
      </p>
    </div>
  );
}
