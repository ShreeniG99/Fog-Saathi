import type { Alert, EmergencyEvent } from "../../../shared/contract.ts";
import { alertTone } from "../lib/convoy.ts";
import { say, useLang } from "../lib/i18n.ts";
import { ago, clock } from "../lib/format.ts";

const smsText: Record<EmergencyEvent["status"], string> = {
  PENDING: "SMS queued",
  SUBMITTED: "SMS sending",
  DELIVERED: "SMS delivered",
  FAILED: "SMS failed",
};

/** One sentence, big type, saturated colour. Who, what, when, and the last known place. */
export function AlertCard({
  alert,
  name,
  serverNow,
  sms,
  canAck,
  onAck,
}: {
  alert: Alert;
  name: string;
  serverNow: number;
  sms?: EmergencyEvent;
  canAck?: boolean;
  onAck?: () => void;
}) {
  const lang = useLang();
  const tone = alertTone(alert);
  const where = alert.lastKnown ?? alert.evidence;
  return (
    <article className={`alert-card ${tone}`} role="alert">
      <p className="alert-title">
        {alert.acknowledgedAt
          ? say.ok(name, lang)
          : alert.escalatedAt && alert.type !== "GROUP_OUTAGE"
            ? say.escalated(name, alert.notification === "SIMULATED", lang)
            : say.alert(alert.type, name, lang)}
      </p>
      <p className="alert-meta">
        {ago(serverNow - alert.at)} ago
        {alert.escalatedAt && !alert.acknowledgedAt && " · group alerted"}
        {sms && ` · ${smsText[sms.status]} to ${sms.recipient} (demo)`}
        {alert.notification === "NO_CONSENT" && !alert.acknowledgedAt && " · no family contact"}
      </p>
      <div className="alert-actions">
        {where && (
          <a className="btn small light" href={where.mapUrl} target="_blank" rel="noreferrer">
            Last seen {clock(where.timestamp)} · Map
          </a>
        )}
        {canAck && onAck && !alert.acknowledgedAt && (
          <button className="btn small light" onClick={onAck}>
            We're OK
          </button>
        )}
      </div>
    </article>
  );
}
