import type { ClientMessage, ServerMessage } from "../../../shared/contract.ts";
import { api, ApiProblem } from "./api.ts";

export type SocketStatus = "connecting" | "open" | "closed";

type Handlers = {
  onMessage: (m: ServerMessage) => void;
  onStatus: (s: SocketStatus) => void;
  onOpen: () => void;
  /** The session is no longer valid (ride ended, removed, expired). */
  onFatal: (e: ApiProblem) => void;
};

function wsUrl(ticket: string) {
  const base =
    import.meta.env.VITE_WS_URL ||
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  return `${base}${base.includes("?") ? "&" : "?"}ticket=${encodeURIComponent(ticket)}`;
}

/**
 * One live connection per ride. Each attempt asks the API for a one-use ticket, then opens
 * the socket. Drops are retried with backoff (1 s → 15 s) and on network/visibility recovery.
 */
export class RideSocket {
  private ws?: WebSocket;
  private tries = 0;
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;
  private opening = false;
  private tripId: string;
  private token: string;
  private h: Handlers;

  constructor(tripId: string, token: string, handlers: Handlers) {
    this.tripId = tripId;
    this.token = token;
    this.h = handlers;
  }

  start() {
    this.stopped = false;
    addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    void this.open();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close();
  }

  get isOpen() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(m: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }

  private wake = () => {
    if (this.stopped || this.ws || this.opening) return;
    if (document.visibilityState !== "visible") return;
    clearTimeout(this.timer);
    this.tries = 0;
    void this.open();
  };

  private async open() {
    if (this.stopped || this.opening) return;
    this.opening = true;
    this.h.onStatus("connecting");
    let ticket: string;
    try {
      ({ ticket } = await api.ticket(this.tripId, this.token));
    } catch (e) {
      this.opening = false;
      if (e instanceof ApiProblem && [401, 403, 404, 410].includes(e.status)) {
        this.stopped = true;
        this.h.onStatus("closed");
        this.h.onFatal(e);
        return;
      }
      this.retry();
      return;
    }
    if (this.stopped) {
      this.opening = false;
      return;
    }
    const ws = new WebSocket(wsUrl(ticket));
    this.ws = ws;
    this.opening = false;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.tries = 0;
      this.h.onStatus("open");
      this.h.onOpen();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      try {
        this.h.onMessage(JSON.parse(String(e.data)));
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      this.h.onStatus("closed");
      this.retry();
    };
    ws.onerror = () => ws.close();
  }

  private retry() {
    if (this.stopped) return;
    const delay = Math.min(15_000, 1_000 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.open(), delay);
  }
}
