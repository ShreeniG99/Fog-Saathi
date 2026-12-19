// Message and data contract shared by the backend and the web app.
// Times are Unix milliseconds unless the name ends in "At" on a trip/member
// record (createdAt, startedAt, completedAt, expiresAt), which are seconds.

// ---- Tuning (starting values; calibrate in field tests) ----
/** A GPS fix older than this is stale. */
export const FRESH_MS = 30_000;
/** No heartbeat for this long means signal lost. */
export const SIGNAL_MS = 45_000;
/** Stopped this long (others moving) opens an UNEXPECTED_STOP alert. */
export const STOP_MS = 60_000;
/** An unacknowledged alert escalates after this long. */
export const ESCALATION_MS = 90_000;
/** Behind the leader by LAG_THRESHOLD_M for this long means falling behind. */
export const LAG_MS = 15_000;
export const LAG_THRESHOLD_M = 1_000;
/** Off the shared route this long opens ROUTE_DEVIATION. */
export const ROUTE_DEVIATION_MS = 30_000;
/** At or above this speed a rider is MOVING. */
export const MOVING_SPEED_KPH = 5;
export const TRAFFIC_SLOW_SPEED_KPH = 20;
export const TRAFFIC_JAM_SPEED_KPH = 10;
export const TRAFFIC_SLOW_MS = 15_000;
export const TRAFFIC_JAM_MS = 30_000;
/** Riders stopping within this window and distance count as a shared pause. */
export const GROUP_PAUSE_MS = 20_000;
export const GROUP_PAUSE_DISTANCE_M = 100;

// Client-only rule for the main feature: warn vehicles approaching a stopped member.
export const STOPPED_AHEAD_MS = 10_000;
export const STOPPED_AHEAD_RANGE_M = 1_000;

// ---- Basic types ----
export type LatLng = [number, number];

export type Fix = {
  latitude: number;
  longitude: number;
  /** metres */
  accuracy: number;
  /** m/s, null when the device does not report it */
  speed: number | null;
  /** degrees, null when unknown */
  heading: number | null;
  timestamp: number;
};

export type Motion = "MOVING" | "STOPPED" | "UNKNOWN";
export type Connection = "ONLINE" | "STALE" | "OFFLINE";
export type Traffic = "CLEAR" | "SLOW" | "JAMMED";
export type RiskLevel = "NORMAL" | "CAUTION" | "WARNING" | "CRITICAL";
export type PauseMode = "break" | "fuel";
export type Role = "ORGANIZER" | "MEMBER";
export type TripStatus = "CREATED" | "ACTIVE" | "COMPLETED";
export type GroupStatus =
  | "LOBBY"
  | "MOVING"
  | "PAUSED"
  | "ATTENTION"
  | "OUTAGE"
  | "IDLE"
  | "COMPLETED";

export type RiderState = {
  participantId: string;
  sharing: boolean;
  fix?: Fix;
  lastSeenAt?: number;
  lastHeartbeatAt?: number;
  speedKph?: number;
  motion: Motion;
  /** metres travelled */
  metres: number;
  movingSeconds: number;
  risk: RiskLevel;
  connection?: Connection;
  signalLost?: boolean;
  stoppedSince?: number;
  wasMoving?: boolean;
  pause?: PauseMode;
  /** metres along the shared route, when matched reliably */
  progress?: number;
  routeConfidence?: number;
  offRouteSince?: number;
  behindSince?: number;
  slowSince?: number;
  traffic?: Traffic;
  incidentAt?: number;
};

export type Member = {
  participantId: string;
  name: string;
  role: Role;
  ready?: boolean;
};

export type AlertType =
  | "UNEXPECTED_STOP"
  | "SIGNAL_LOST"
  | "FALLING_BEHIND"
  | "ROUTE_DEVIATION"
  | "STUCK_IN_TRAFFIC"
  | "POSSIBLE_CRASH"
  | "POSSIBLE_SKID"
  | "POSSIBLE_INCIDENT"
  | "HELP"
  | "GROUP_OUTAGE";

export type AlertStatus = "OPEN" | "ACKNOWLEDGED" | "ESCALATED" | "RESOLVED";

export type AlertEvidence = {
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp: number;
  mapUrl: string;
};

export type Alert = {
  id: string;
  type: AlertType;
  participantId: string;
  /** opened at */
  at: number;
  status?: AlertStatus;
  severity?: RiskLevel;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
  escalatedAt?: number;
  resolvedAt?: number;
  notification?: "SIMULATED" | "NO_CONSENT";
  lastKnown?: AlertEvidence;
  evidence?: AlertEvidence;
};

export type EmergencyEvent = {
  id: string;
  alertId: string;
  participantId: string;
  alertType: AlertType;
  status: "PENDING" | "SUBMITTED" | "DELIVERED" | "FAILED";
  /** masked phone number */
  recipient: string;
  createdAt: number;
  updatedAt: number;
  submittedAt?: number;
  deliveredAt?: number;
};

export type StopKind = "TEA" | "BREAK" | "FUEL" | "OTHER";
export type Stop = {
  id: string;
  kind: StopKind;
  label: string;
  latitude: number;
  longitude: number;
  createdAt: number;
  createdBy: string;
};

export type DemoMode =
  | "ride"
  | "traffic"
  | "crash"
  | "skid"
  | "deviation"
  | "outage"
  | "stop"
  | "lag"
  | "lost"
  | "help"
  | "ack"
  | "break"
  | "incident";

export type Convoy = {
  moving: number;
  stopped: number;
  stale: number;
  paused: boolean;
  outage: boolean;
  spread?: number;
};

export type IntelRider = {
  participantId: string;
  name: string;
  speedKph?: number;
  accuracy?: number;
  motion: Motion;
  traffic: Traffic;
  connection?: Connection;
  pause?: PauseMode;
  fresh: boolean;
  gapAheadM?: number;
  gapBehindM?: number;
};

export type IntelPair = {
  from: string;
  to: string;
  metres: number;
  roadMetres?: number;
};

export type TripIntel = {
  at: number;
  riders: IntelRider[];
  pairs: IntelPair[];
  jams: string[];
  spreadM?: number;
};

export type SnapshotRider = RiderState & {
  name: string;
  role: Role;
  ready?: boolean;
  distanceToLeaderM?: number;
  distanceToTailM?: number;
};

export type Snapshot = {
  type: "TRIP_SNAPSHOT";
  tripId: string;
  version: number;
  name: string;
  destination?: string;
  convoy: Convoy;
  groupStatus: GroupStatus;
  organizerId?: string;
  participantCount: number;
  createdAt?: number;
  startedAt?: number;
  completedAt?: number;
  demo?: DemoMode;
  route?: LatLng[];
  stops: Stop[];
  intel: TripIntel;
  status: TripStatus;
  expiresAt: number;
  /** empty once the ride is completed */
  inviteCode: string;
  alerts: Alert[];
  resolvedAlerts: Alert[];
  emergencyEvents: EmergencyEvent[];
  riders: SnapshotRider[];
};

export type SocketEventType =
  | "RIDE_STATUS"
  | "PARTICIPANT_JOINED"
  | "PARTICIPANT_LEFT"
  | "ALERT_CREATED"
  | "ALERT_UPDATED"
  | "ALERT_RESOLVED"
  | "EMERGENCY_EVENT"
  | "STOPS_UPDATED"
  | "INTEL_UPDATE"
  | "GROUP_STATUS";

/** Small change events, always followed by a full TRIP_SNAPSHOT. */
export type SocketEvent = {
  type: SocketEventType;
  tripId: string;
  at: number;
  data: Record<string, unknown>;
};

export type SocketError = { type: "ERROR"; status: number; message: string };

export type ServerMessage = Snapshot | SocketEvent | SocketError;

// ---- Messages from the phone ----
export type ClientMessage =
  | { action: "getSnapshot" }
  | {
      action: "heartbeat";
      startSharing?: boolean;
      breakMode?: "break" | "fuel" | "resume";
    }
  | {
      action: "locationUpdate";
      latitude: number;
      longitude: number;
      accuracy: number;
      speed: number | null;
      heading: number | null;
      timestamp: number;
    }
  | { action: "motionEvent"; linear: number; rotation: number; at: number };

// ---- HTTP responses ----
export type Session = {
  tripId: string;
  participantId: string;
  token: string;
  inviteCode?: string;
};

export type InvitePreview = {
  name: string;
  organizer: string;
  count: number;
  active: boolean;
};

export type ApiError = { status: number; message: string };
