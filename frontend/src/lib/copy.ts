import type { AlertType } from "../../../shared/contract.ts";

const roundM = (m: number) => (m >= 1000 ? Math.round(m / 100) * 100 : Math.max(50, Math.round(m / 50) * 50));
const spokenDistance = (m: number) => {
  const r = roundM(m);
  if (r >= 1000) return `${(r / 1000).toFixed(1).replace(/\.0$/, "")} kilometres`;
  return `${r} metres`;
};

const alerts: Record<AlertType, (name: string) => string> = {
  UNEXPECTED_STOP: (n) => `${n} has stopped. Checking if they are OK.`,
  SIGNAL_LOST: (n) => `Lost contact with ${n}.`,
  FALLING_BEHIND: (n) => `${n} is falling behind.`,
  ROUTE_DEVIATION: (n) => `${n} has left the route.`,
  STUCK_IN_TRAFFIC: (n) => `${n} is stuck in traffic.`,
  POSSIBLE_CRASH: (n) => `${n} may have had a crash. Check on them.`,
  POSSIBLE_SKID: (n) => `${n}'s vehicle may have skidded.`,
  POSSIBLE_INCIDENT: (n) => `Possible incident with ${n}.`,
  HELP: (n) => `${n} needs help.`,
  GROUP_OUTAGE: () => `Lost contact with the whole group.`,
};

/** Spoken and on-screen lines. Kept short: who, what, where, what to do. */
export const say = {
  stoppedAhead: (name: string, m: number) => `${name} has stopped ${spokenDistance(m)} ahead. Slow down.`,
  alert: (type: AlertType, name: string) => alerts[type](name),
  ok: (name: string) => `${name} says they're OK.`,
  escalated: (name: string, family: boolean) =>
    family ? `${name} hasn't replied. Their family contact is being told.` : `${name} hasn't replied. Please try to reach them.`,
  backInContact: (name: string) => `${name} is back in contact.`,
  groupBack: () => `Contact with the group is back.`,
  areYouOk: () => `Are you OK? Tap "I'm OK".`,
  started: () => `FogSaathi is watching your group. It will stay quiet until something needs attention.`,
  ended: () => `The ride has ended.`,
  soundCheck: () => `Sound check. FogSaathi can speak.`,
};

/** UI labels that matter most while driving. */
export const label = {
  imOk: "I'm OK",
  slowDown: "Slow down",
  break: "Break",
  fuel: "Fuel",
  resume: "Resume",
  help: "Help",
  keepOpen: "Keep this page open and the phone on charge.",
};
