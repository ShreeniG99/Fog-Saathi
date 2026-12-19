import type { Session } from "../../../shared/contract.ts";

// Each phone keeps its own private session per ride. The token never leaves this device
// except as the Authorization header to our API.
export type StoredSession = Session & { name: string };

const key = (tripId: string) => `fogsaathi:session:${tripId}`;

export function saveSession(s: StoredSession) {
  localStorage.setItem(key(s.tripId), JSON.stringify(s));
}

export function loadSession(tripId: string): StoredSession | undefined {
  try {
    const raw = localStorage.getItem(key(tripId));
    return raw ? (JSON.parse(raw) as StoredSession) : undefined;
  } catch {
    return undefined;
  }
}

export function forgetSession(tripId: string) {
  localStorage.removeItem(key(tripId));
}

export function inviteLink(inviteCode: string) {
  return `${location.origin}/join/${inviteCode}`;
}
