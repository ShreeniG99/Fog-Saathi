import type {
  Member,
  Alert,
  EmergencyEvent,
  RiderState,
  Snapshot,
  GroupStatus,
} from "../../shared/contract.ts";
export type Person = Member & {
  hash: string;
  contact?: string;
  contactConsent?: boolean;
  joinedAt?: number;
  leftAt?: number;
  membershipStatus?: "ACTIVE" | "LEFT";
  expiresAt?: number;
};
export type Trip = {
  tripId: string;
  version: number;
  name: string;
  inviteCode: string;
  status: Snapshot["status"];
  expiresAt: number;
  organizerId?: string;
  groupStatus?: GroupStatus;
  createdAt?: number;
  startedAt?: number;
  completedAt?: number;
  members: Person[];
  states: RiderState[];
  alerts: Alert[];
  resolvedAlerts: Alert[];
  emergencyEvents: EmergencyEvent[];
  destination?: string;
  route?: Snapshot["route"];
  stops?: Snapshot["stops"];
  demo?: Snapshot["demo"];
  demoStarted?: number;
  modeSince?: number;
};
export type Identity = { tripId: string; participantId: string };
export type Socket = Identity & { connectionId: string; expiresAt: number };

export interface Store {
  load(id: string): Promise<Trip | undefined>;
  commit(before: Trip | undefined, after: Trip): Promise<boolean>;
  bind(socket: Socket): Promise<void>;
  take(id: string): Promise<Socket | undefined>;
  lookup(id: string): Promise<Socket | undefined>;
  list(tripId: string): Promise<Socket[]>;
}
export type Transport = {
  push: (id: string, event: unknown) => Promise<void>;
};
export class Memory implements Store {
  trips = new Map<string, Trip>();
  sockets = new Map<string, Socket>();
  async load(id: string) {
    return structuredClone(this.trips.get(id));
  }
  async commit(before: Trip | undefined, after: Trip) {
    if (this.trips.get(after.tripId)?.version !== before?.version) return false;
    this.trips.set(after.tripId, structuredClone(after));
    return true;
  }
  async bind(s: Socket) {
    this.sockets.set(s.connectionId, s);
  }
  async lookup(id: string) {
    return this.sockets.get(id);
  }
  async take(id: string) {
    const v = this.sockets.get(id);
    this.sockets.delete(id);
    return v;
  }
  async list(id: string) {
    return [...this.sockets.values()].filter((s) => s.tripId === id);
  }
  cleanup() {
    for (const [id, a] of [...this.trips, ...this.sockets])
      if (a.expiresAt <= Date.now() / 1000) {
        this.trips.delete(id);
        this.sockets.delete(id);
      }
  }
}
