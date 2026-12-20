import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ServerMessage, Snapshot } from "../../../shared/contract.ts";
import { api, ApiProblem, type TripAction } from "./api.ts";
import { CHECK_IN_TYPES, findStoppedAhead, type StoppedAhead } from "./convoy.ts";
import { say } from "./copy.ts";
import { forgetSession, loadSession } from "./session.ts";
import { RideSocket, type SocketStatus } from "./socket.ts";
import { Tracker, type LocalFix } from "./tracker.ts";
import { announce, unlockAudio, type Level } from "./voice.ts";
import { keepAwake, releaseAwake } from "./wakelock.ts";

const CRITICAL_TYPES = new Set(["POSSIBLE_CRASH", "POSSIBLE_INCIDENT", "HELP", "GROUP_OUTAGE"]);
const QUIET_TYPES = new Set(["STUCK_IN_TRAFFIC", "ROUTE_DEVIATION"]);

/** Speaks each change once. Built from snapshot differences, so a missed event is not lost. */
class Announcer {
  private spoken = new Set<string>();
  private seeded = false;
  private firstAhead = new Map<string, number>();

  private say(key: string, text: string, level: Level) {
    if (this.spoken.has(key)) return;
    this.spoken.add(key);
    announce(text, level);
  }

  snapshot(prev: Snapshot | undefined, next: Snapshot, meId: string) {
    const names = new Map<string, string>();
    for (const r of [...(prev?.riders ?? []), ...next.riders]) names.set(r.participantId, r.name);
    const name = (id: string) => names.get(id) ?? "A member";

    if (!this.seeded) {
      // Do not replay history on load or reconnect. Only ask this rider to check in.
      this.seeded = true;
      for (const a of next.alerts) {
        this.spoken.add(`${a.id}:open`);
        if (a.acknowledgedAt) this.spoken.add(`${a.id}:ack`);
        if (a.escalatedAt) this.spoken.add(`${a.id}:esc`);
      }
      return;
    }

    for (const a of next.alerts) {
      if (a.participantId === meId && a.type !== "GROUP_OUTAGE") {
        if (!a.acknowledgedAt && CHECK_IN_TYPES.includes(a.type)) {
          this.say(`${a.id}:self`, say.areYouOk(), "critical");
          if (a.escalatedAt) this.say(`${a.id}:self-esc`, say.areYouOk(), "critical");
        }
        continue;
      }
      if (a.type === "FALLING_BEHIND" || QUIET_TYPES.has(a.type)) {
        this.say(`${a.id}:open`, say.alert(a.type, name(a.participantId)), "info");
        continue;
      }
      this.say(
        `${a.id}:open`,
        say.alert(a.type, name(a.participantId)),
        CRITICAL_TYPES.has(a.type) ? "critical" : "warn",
      );
      if (a.acknowledgedAt && a.acknowledgedBy === a.participantId)
        this.say(`${a.id}:ack`, say.ok(name(a.participantId)), "info");
      else if (a.escalatedAt && !a.acknowledgedAt)
        this.say(
          `${a.id}:esc`,
          say.escalated(name(a.participantId), a.notification === "SIMULATED"),
          "critical",
        );
    }

    for (const old of prev?.alerts ?? []) {
      if (next.alerts.some((a) => a.id === old.id)) continue;
      if (old.type === "SIGNAL_LOST" && old.participantId !== meId)
        this.say(`${old.id}:back`, say.backInContact(name(old.participantId)), "info");
      if (old.type === "GROUP_OUTAGE") this.say(`${old.id}:back`, say.groupBack(), "info");
    }

    if (prev?.status === "ACTIVE" && next.status === "COMPLETED")
      this.say(`${next.tripId}:ended`, say.ended(), "info");
  }

  stoppedAhead(list: StoppedAhead[]) {
    for (const s of list) {
      const first = this.firstAhead.get(s.key);
      if (first === undefined) {
        this.firstAhead.set(s.key, s.metres);
        this.say(`ahead:${s.key}`, say.stoppedAhead(s.rider.name, s.metres), "warn");
      } else if (first >= 450 && s.metres < 300) {
        // Remind once more when close.
        this.say(`ahead-near:${s.key}`, say.stoppedAhead(s.rider.name, s.metres), "warn");
      }
    }
  }

  speak(key: string, text: string, level: Level) {
    this.say(key, text, level);
  }
}

export type Ride = ReturnType<typeof useRide>;

export function useRide(tripId: string) {
  const session = useMemo(() => loadSession(tripId), [tripId]);
  const [snap, setSnap] = useState<Snapshot>();
  const [conn, setConn] = useState<SocketStatus>("connecting");
  const [fatal, setFatal] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [gpsIssue, setGpsIssue] = useState<string>();
  const [myFix, setMyFix] = useState<LocalFix>();
  const [tracking, setTracking] = useState(false);
  const [pausedFor, setPausedFor] = useState<number>();
  const [ahead, setAhead] = useState<StoppedAhead[]>([]);
  const [now, setNow] = useState(Date.now());

  const snapRef = useRef<Snapshot | undefined>(undefined);
  const offset = useRef(0);
  const socket = useRef<RideSocket | undefined>(undefined);
  const tracker = useRef<Tracker | undefined>(undefined);
  const announcer = useRef(new Announcer());
  const distances = useRef(new Map<string, number>());
  const myFixRef = useRef<LocalFix | undefined>(undefined);

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  const apply = useCallback(
    (next: Snapshot) => {
      const prev = snapRef.current;
      if (prev && next.version < prev.version) return;
      if (next.intel?.at) offset.current = next.intel.at - Date.now();
      snapRef.current = next;
      if (session) announcer.current.snapshot(prev, next, session.participantId);
      if (next.status === "COMPLETED") {
        tracker.current?.stop();
        releaseAwake();
      }
      setSnap(next);
    },
    [session],
  );

  // Connection lifecycle.
  useEffect(() => {
    if (!session) return;
    let alive = true;
    api
      .getTrip(tripId, session.token)
      .then((s) => alive && apply(s))
      .catch((e: ApiProblem) => {
        if (alive && [401, 403, 404].includes(e.status)) setFatal(e.message);
      });
    const s = new RideSocket(tripId, session.token, {
      onMessage: (m: ServerMessage) => {
        if (m.type === "TRIP_SNAPSHOT") apply(m);
        else if (m.type === "ERROR") {
          if (m.status === 409 && /sharing first/i.test(m.message)) tracker.current?.heartbeat();
          else if (m.status === 422) setGpsIssue(m.message);
          else if (m.status !== 409) setNotice(m.message);
        }
      },
      onStatus: setConn,
      onOpen: () => {
        tracker.current?.resume();
        s.send({ action: "getSnapshot" });
      },
      onFatal: (e) => setFatal(e.message),
    });
    socket.current = s;
    s.start();
    return () => {
      alive = false;
      s.stop();
      tracker.current?.stop();
      releaseAwake();
    };
  }, [tripId, session, apply]);

  // Demo rides move on the server timer. The AWS timer runs once a minute, so the
  // page asks for a fresh snapshot each second while a demo ride is active.
  useEffect(() => {
    if (!snap?.demo || snap.status !== "ACTIVE" || !session) return;
    const t = setInterval(() => {
      api
        .getTrip(tripId, session.token)
        .then(apply)
        .catch(() => {});
    }, 1000);
    return () => clearInterval(t);
  }, [snap?.demo, snap?.status, tripId, session, apply]);

  // A 1 s clock for countdowns, plus the stopped-ahead check.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      const s = snapRef.current;
      if (!s || !session || s.status !== "ACTIVE") return;
      const list = findStoppedAhead({
        riders: s.riders,
        meId: session.participantId,
        myFix: myFixRef.current,
        serverNow: serverNow(),
        lastDistances: distances.current,
      });
      setAhead(list);
      if (tracker.current?.running || s.demo) announcer.current.stoppedAhead(list);
    }, 1000);
    return () => clearInterval(t);
  }, [session, serverNow]);

  // Browsers may hold GPS while the page is hidden. Short app switches are normal:
  // only tell the user when location was off for a long time, and resume at once.
  useEffect(() => {
    let hiddenAt: number | undefined;
    const onVis = () => {
      if (!tracker.current?.running) return;
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt) {
        const gap = Date.now() - hiddenAt;
        hiddenAt = undefined;
        if (gap > 30_000) setPausedFor(gap);
        tracker.current?.resume();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  /** Must run inside a tap: unlocks sound, keeps the screen on and starts sharing. */
  const begin = useCallback(() => {
    unlockAudio();
    void keepAwake();
    const s = snapRef.current;
    if (s && !s.demo && !tracker.current) {
      tracker.current = new Tracker(
        (m) => socket.current?.send(m) ?? false,
        (f) => {
          myFixRef.current = f;
          setMyFix(f);
        },
        setGpsIssue,
      );
    }
    tracker.current?.start();
    setTracking(true);
    announcer.current.speak(`${tripId}:started`, say.started(), "info");
  }, [tripId]);

  const act = useCallback(
    async (action: TripAction, body?: object) => {
      if (!session) return;
      try {
        apply(await api.act(tripId, session.token, action, body));
      } catch (e) {
        setNotice((e as Error).message);
      }
    },
    [session, tripId, apply],
  );

  const pause = useCallback((mode: "break" | "fuel" | "resume") => {
    if (!tracker.current?.heartbeat(mode)) setNotice("Not connected. Try again in a moment.");
  }, []);

  const stopSharing = useCallback(async () => {
    tracker.current?.stop();
    tracker.current = undefined;
    setTracking(false);
    releaseAwake();
    await act("stop-sharing");
  }, [act]);

  const leave = useCallback(async () => {
    if (!session) return;
    try {
      tracker.current?.stop();
      await api.leave(tripId, session.token);
      forgetSession(tripId);
      setFatal("You left this ride.");
    } catch (e) {
      setNotice((e as Error).message);
    }
  }, [session, tripId]);

  return {
    session,
    snap,
    conn,
    fatal,
    notice,
    clearNotice: () => setNotice(undefined),
    gpsIssue,
    myFix,
    tracking,
    pausedFor,
    clearPausedFor: () => setPausedFor(undefined),
    ahead,
    now,
    serverNow,
    begin,
    act,
    pause,
    stopSharing,
    leave,
    setNotice,
  };
}
