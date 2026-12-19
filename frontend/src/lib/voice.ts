import type { Lang } from "./i18n.ts";

// Voice alerts use the phone's own speech engine. Browsers only allow sound after a tap,
// so unlockAudio() must run inside the Start tap (and the lobby's sound test).

export type Level = "info" | "warn" | "critical";

let ctx: AudioContext | undefined;
let unlocked = false;

export function isAudioUnlocked() {
  return unlocked;
}

export function unlockAudio() {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) {
      ctx ??= new Ctor();
      void ctx.resume();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.02);
    }
  } catch {
    /* no Web Audio */
  }
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
    speechSynthesis.getVoices();
  }
  unlocked = true;
}

/** A short earcon before speech: one tone for info, two for warnings, three rising for critical. */
export function chime(level: Level) {
  if (!ctx) return;
  const tones = level === "critical" ? [660, 880, 1100] : level === "warn" ? [880, 660] : [740];
  const start = ctx.currentTime + 0.02;
  tones.forEach((freq, i) => {
    const o = ctx!.createOscillator();
    const g = ctx!.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    const t = start + i * 0.18;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(ctx!.destination);
    o.start(t);
    o.stop(t + 0.17);
  });
}

function pickVoice(lang: Lang) {
  if (!("speechSynthesis" in window)) return undefined;
  const voices = speechSynthesis.getVoices();
  const want = lang === "hi" ? ["hi-IN", "hi"] : ["en-IN", "en-GB", "en-US", "en"];
  for (const tag of want) {
    const v = voices.find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(tag.toLowerCase()));
    if (v) return v;
  }
  return undefined;
}

export function hasVoiceFor(lang: Lang) {
  return !!pickVoice(lang);
}

/** Speak once. Critical alerts interrupt whatever is being said. */
export function announce(text: string, lang: Lang, level: Level = "warn") {
  if (!unlocked) return;
  if (level !== "info" && "vibrate" in navigator) {
    navigator.vibrate(level === "critical" ? [400, 150, 400, 150, 400] : [250, 120, 250]);
  }
  chime(level);
  if (!("speechSynthesis" in window)) return;
  if (level === "critical") speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(lang);
  if (voice) u.voice = voice;
  u.lang = voice?.lang ?? (lang === "hi" ? "hi-IN" : "en-IN");
  u.rate = 0.95;
  u.volume = 1;
  setTimeout(() => speechSynthesis.speak(u), level === "critical" ? 650 : 450);
}
