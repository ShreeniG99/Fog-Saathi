import { useState } from "react";

export type ContactValue = { contact: string; consent: boolean };

/** Optional family number for the SMS escalation. International format, explicit consent. */
export function ContactField({
  value,
  onChange,
}: {
  value: ContactValue;
  onChange: (v: ContactValue) => void;
}) {
  const [open, setOpen] = useState(!!value.contact);
  if (!open)
    return (
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>
        + Add a family contact for emergencies (optional)
      </button>
    );
  return (
    <fieldset className="contact">
      <label>
        <span>Family contact's phone</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+91 98765 43210"
          value={value.contact}
          onChange={(e) => onChange({ ...value, contact: e.target.value })}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.consent}
          onChange={(e) => onChange({ ...value, consent: e.target.checked })}
        />
        <span>
          This person agreed to get an SMS with my last location if I don't respond to a safety
          check.
        </span>
      </label>
    </fieldset>
  );
}

/** Turns the field into the API's { contact, consent }, or an error message. */
export function contactPayload(v: ContactValue): { contact?: string; consent?: boolean } | string {
  const raw = v.contact.replace(/[\s()-]/g, "");
  if (!raw) return {};
  const phone = raw.startsWith("+") ? raw : raw.length === 10 ? `+91${raw}` : `+${raw}`;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return "Enter the phone number with country code, like +91 98765 43210.";
  if (!v.consent) return "Tick the box to confirm your contact agreed to receive an SMS.";
  return { contact: phone, consent: true };
}
