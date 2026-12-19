import { useSyncExternalStore } from "react";
import type { AlertType } from "../../../shared/contract.ts";

export type Lang = "en" | "hi";

const KEY = "fogsaathi:lang";
const listeners = new Set<() => void>();
let current: Lang = (localStorage.getItem(KEY) as Lang) === "hi" ? "hi" : "en";

export function getLang() {
  return current;
}

export function setLang(l: Lang) {
  current = l;
  localStorage.setItem(KEY, l);
  document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

const roundM = (m: number) => (m >= 1000 ? Math.round(m / 100) * 100 : Math.max(50, Math.round(m / 50) * 50));
const spokenDistance = (m: number, lang: Lang) => {
  const r = roundM(m);
  if (r >= 1000) {
    const km = (r / 1000).toFixed(1).replace(/\.0$/, "");
    return lang === "hi" ? `${km} किलोमीटर` : `${km} kilometres`;
  }
  return lang === "hi" ? `${r} मीटर` : `${r} metres`;
};

/** Spoken and on-screen lines. Kept short: who, what, where, what to do. */
export const say = {
  stoppedAhead: (name: string, m: number, lang: Lang) =>
    lang === "hi"
      ? `${name} ${spokenDistance(m, lang)} आगे रुके हैं। धीरे चलिए।`
      : `${name} has stopped ${spokenDistance(m, lang)} ahead. Slow down.`,

  alert: (type: AlertType, name: string, lang: Lang) => {
    const en: Record<AlertType, string> = {
      UNEXPECTED_STOP: `${name} has stopped. Checking if they are OK.`,
      SIGNAL_LOST: `Lost contact with ${name}.`,
      FALLING_BEHIND: `${name} is falling behind.`,
      ROUTE_DEVIATION: `${name} has left the route.`,
      STUCK_IN_TRAFFIC: `${name} is stuck in traffic.`,
      POSSIBLE_CRASH: `${name} may have had a crash. Check on them.`,
      POSSIBLE_SKID: `${name}'s vehicle may have skidded.`,
      POSSIBLE_INCIDENT: `Possible incident with ${name}.`,
      HELP: `${name} needs help.`,
      GROUP_OUTAGE: `Lost contact with the whole group.`,
    };
    const hi: Record<AlertType, string> = {
      UNEXPECTED_STOP: `${name} रुक गए हैं। हम पूछ रहे हैं कि वे ठीक हैं या नहीं।`,
      SIGNAL_LOST: `${name} से संपर्क टूट गया है।`,
      FALLING_BEHIND: `${name} पीछे छूट रहे हैं।`,
      ROUTE_DEVIATION: `${name} रास्ते से हट गए हैं।`,
      STUCK_IN_TRAFFIC: `${name} जाम में फँसे हैं।`,
      POSSIBLE_CRASH: `${name} के साथ दुर्घटना हो सकती है। उनसे संपर्क कीजिए।`,
      POSSIBLE_SKID: `${name} की गाड़ी फिसल गई हो सकती है।`,
      POSSIBLE_INCIDENT: `${name} के साथ कोई घटना हो सकती है।`,
      HELP: `${name} को मदद चाहिए।`,
      GROUP_OUTAGE: `पूरे समूह से संपर्क टूट गया है।`,
    };
    return (lang === "hi" ? hi : en)[type];
  },

  ok: (name: string, lang: Lang) =>
    lang === "hi" ? `${name} ने बताया कि वे ठीक हैं।` : `${name} says they're OK.`,

  escalated: (name: string, family: boolean, lang: Lang) =>
    lang === "hi"
      ? family
        ? `${name} ने जवाब नहीं दिया। परिवार को सूचना भेजी जा रही है।`
        : `${name} ने जवाब नहीं दिया। कृपया उनसे संपर्क कीजिए।`
      : family
        ? `${name} hasn't replied. Their family contact is being told.`
        : `${name} hasn't replied. Please try to reach them.`,

  backInContact: (name: string, lang: Lang) =>
    lang === "hi" ? `${name} से फिर संपर्क हो गया।` : `${name} is back in contact.`,

  groupBack: (lang: Lang) =>
    lang === "hi" ? `समूह से फिर संपर्क हो गया।` : `Contact with the group is back.`,

  areYouOk: (lang: Lang) =>
    lang === "hi"
      ? `क्या आप ठीक हैं? "मैं ठीक हूँ" दबाइए।`
      : `Are you OK? Tap "I'm OK".`,

  started: (lang: Lang) =>
    lang === "hi"
      ? `फॉगसाथी आपके समूह पर नज़र रख रहा है।`
      : `FogSaathi is watching your group. It will stay quiet until something needs attention.`,

  ended: (lang: Lang) => (lang === "hi" ? `सफ़र समाप्त हो गया।` : `The ride has ended.`),

  soundCheck: (lang: Lang) =>
    lang === "hi" ? `आवाज़ ठीक है। फॉगसाथी बोल सकता है।` : `Sound check. FogSaathi can speak.`,
};

/** UI labels that matter most while driving. */
export const label = {
  imOk: (l: Lang) => (l === "hi" ? "मैं ठीक हूँ" : "I'm OK"),
  slowDown: (l: Lang) => (l === "hi" ? "धीरे चलिए" : "Slow down"),
  break: (l: Lang) => (l === "hi" ? "ब्रेक" : "Break"),
  fuel: (l: Lang) => (l === "hi" ? "पेट्रोल" : "Fuel"),
  resume: (l: Lang) => (l === "hi" ? "फिर चलें" : "Resume"),
  help: (l: Lang) => (l === "hi" ? "मदद" : "Help"),
  keepOpen: (l: Lang) =>
    l === "hi"
      ? "यह पेज खुला रखें और फ़ोन चार्जिंग पर लगाएँ।"
      : "Keep this page open and the phone on charge.",
};
