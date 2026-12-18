import type { Trip } from "../data/store.ts";
import {
  FRESH_MS,
  type RiderState,
  type IntelPair,
  type IntelRider,
  type TripIntel,
} from "../../shared/contract.ts";
import { distance } from "../../shared/distance.ts";

// Intelligence engine: builds a live report of every rider with speed,
// road/tail gaps and pairwise distances for all connected members.
export function buildIntel(t: Trip, now: number): TripIntel {
  const active = t.members.filter(
    (m) => (m.membershipStatus ?? "ACTIVE") === "ACTIVE",
  );
  const rows = active.map((m) => ({
    m,
    s: t.states.find((x) => x.participantId === m.participantId),
  }));
  const freshState = (s: RiderState | undefined): s is RiderState =>
    !!s &&
    s.sharing &&
    !s.signalLost &&
    !!s.fix &&
    now - s.fix.timestamp <= FRESH_MS;
  const ranked = rows
    .filter(
      (r) =>
        freshState(r.s) &&
        !r.s?.pause &&
        r.s?.progress !== undefined,
    )
    .sort((a, b) => a.s!.progress! - b.s!.progress!);
  const ahead = new Map<string, number>();
  const behind = new Map<string, number>();
  ranked.forEach((r, i) => {
    const progress = r.s!.progress!;
    if (i + 1 < ranked.length)
      ahead.set(r.m.participantId, ranked[i + 1].s!.progress! - progress);
    if (i > 0)
      behind.set(r.m.participantId, progress - ranked[i - 1].s!.progress!);
  });
  const jams: string[] = [];
  const riders: IntelRider[] = rows.map(({ m, s }) => {
    const fresh = freshState(s);
    const traffic = s?.traffic ?? "CLEAR";
    if (fresh && traffic === "JAMMED") jams.push(m.participantId);
    return {
      participantId: m.participantId,
      name: m.name,
      speedKph: fresh ? s?.speedKph : undefined,
      accuracy: fresh ? s?.fix?.accuracy : undefined,
      motion: s?.motion ?? "UNKNOWN",
      traffic,
      connection: s?.connection,
      pause: s?.pause,
      fresh,
      gapAheadM: ahead.get(m.participantId),
      gapBehindM: behind.get(m.participantId),
    };
  });
  const sharing = rows.filter((r) => freshState(r.s));
  const pairs: IntelPair[] = [];
  for (let i = 0; i < sharing.length; i++)
    for (let j = i + 1; j < sharing.length; j++) {
      const a = sharing[i],
        b = sharing[j];
      const pair: IntelPair = {
        from: a.m.participantId,
        to: b.m.participantId,
        metres: distance(a.s!.fix!, b.s!.fix!),
      };
      if (a.s!.progress !== undefined && b.s!.progress !== undefined)
        pair.roadMetres = Math.abs(a.s!.progress - b.s!.progress);
      pairs.push(pair);
    }
  const progressList = ranked.map((r) => r.s!.progress!);
  return {
    at: now,
    riders,
    pairs,
    jams,
    spreadM:
      progressList.length > 1
        ? Math.max(...progressList) - Math.min(...progressList)
        : undefined,
  };
}
