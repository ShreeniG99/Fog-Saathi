export type Session = { tripId: string; participantId: string; token: string };
export type Invite = {
  name: string;
  organizer: string;
  count: number;
  active: boolean;
};
export type InvitePreview = Invite;
export type Fix = {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  timestamp: number;
};
export type MovementStatus = "MOVING" | "STOPPED" | "UNKNOWN";
export type RiskLevel = "NORMAL" | "CAUTION" | "WARNING" | "CRITICAL";
export type ConnectionStatus = "ONLINE" | "STALE" | "OFFLINE";
export type GroupStatus =
  | "LOBBY"
  | "MOVING"
  | "PAUSED"
  | "IDLE"
  | "ATTENTION"
  | "OUTAGE"
  | "COMPLETED";
export type AlertType =
  | "UNEXPECTED_STOP"
  | "SIGNAL_LOST"
  | "HELP"
  | "FALLING_BEHIND"
  | "POSSIBLE_INCIDENT"
  | "POSSIBLE_CRASH"
  | "POSSIBLE_SKID"
  | "ROUTE_DEVIATION"
  | "STUCK_IN_TRAFFIC"
  | "GROUP_OUTAGE";
export type TrafficLevel = "CLEAR" | "SLOW" | "JAMMED";
export type Traffic = TrafficLevel;
export type Motion = MovementStatus;
export type Connection = ConnectionStatus;
export type StopKind = "TEA" | "BREAK" | "FUEL" | "OTHER";
export type TripStop = {
  id: string;
  kind: StopKind;
  label: string;
  latitude: number;
  longitude: number;
  createdAt: number;
  createdBy: string;
};
export type Stop = TripStop;
export type IntelRider = {
  participantId: string;
  name: string;
  speedKph?: number;
  accuracy?: number;
  motion: MovementStatus;
  traffic: TrafficLevel;
  connection?: ConnectionStatus;
  pause?: "break" | "fuel";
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
export type AlertStatus =
  | "OPEN"
  | "ACKNOWLEDGED"
  | "ESCALATED"
  | "RESOLVED";
export type EmergencyEventStatus =
  | "PENDING"
  | "SUBMITTED"
  | "DELIVERED"
  | "FAILED";
export type AlertEvidence = {
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp: number;
  mapUrl: string;
};
export type EmergencyEvent = {
  id: string;
  alertId: string;
  participantId: string;
  alertType: AlertType;
  status: EmergencyEventStatus;
  recipient: string;
  createdAt: number;
  updatedAt: number;
  submittedAt?: number;
  deliveredAt?: number;
};
export type SocketEvent = {
  type:
    | "ALERT_CREATED"
    | "ALERT_UPDATED"
    | "ALERT_RESOLVED"
    | "EMERGENCY_EVENT"
    | "GROUP_STATUS"
    | "PARTICIPANT_JOINED"
    | "PARTICIPANT_LEFT"
    | "RIDE_STATUS"
    | "INTEL_UPDATE"
    | "STOPS_UPDATED";
  tripId: string;
  at: number;
  data: Record<string, unknown>;
};
export type RiderState = {
  participantId: string;
  sharing: boolean;
  lastHeartbeatAt?: number;
  signalLost?: boolean;
  fix?: Fix;
  metres: number;
  movingSeconds: number;
  speedKph?: number;
  motion: MovementStatus;
  traffic?: TrafficLevel;
  trafficAt?: number;
  slowSince?: number;
  offRouteSince?: number;
  progress?: number;
  behindSince?: number;
  wasMoving?: boolean;
  stoppedSince?: number;
  pause?: "break" | "fuel";
  // Nearby Google Places venue while stopped. Suppresses the false stop alert.
  venue?: { kind: "fuel" | "break"; name: string; distanceM: number; at: number };
  venueCheckedAt?: number;
  routeConfidence?: number;
  risk?: RiskLevel;
  incidentAt?: number;
  connection?: ConnectionStatus;
  joinedAt?: number;
  leftAt?: number;
  membershipStatus?: "ACTIVE" | "LEFT";
  distanceToLeaderM?: number;
  distanceToTailM?: number;
  lastSeenAt?: number;
};
export type Member = {
  ready?: boolean;
  participantId: string;
  name: string;
  role: "ORGANIZER" | "MEMBER";
};
export type Alert = {
  id: string;
  participantId: string;
  type: AlertType;
  status?: AlertStatus;
  severity?: RiskLevel;
  notification?: "SIMULATED" | "NO_CONSENT";
  at: number;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
  escalatedAt?: number;
  resolvedAt?: number;
  evidence?: AlertEvidence;
  lastKnown?: AlertEvidence;
};
export type Snapshot = {
  type: "TRIP_SNAPSHOT";
  tripId: string;
  version: number;
  name: string;
  inviteCode: string;
  status: "CREATED" | "ACTIVE" | "COMPLETED";
  riders: (Member & RiderState)[];
  alerts: Alert[];
  resolvedAlerts: Alert[];
  emergencyEvents: EmergencyEvent[];
  groupStatus?: GroupStatus;
  organizerId?: string;
  participantCount?: number;
  createdAt?: number;
  startedAt?: number;
  completedAt?: number;
  demo?: DemoMode;
  destination?: string;
  convoy: {
    moving: number;
    stopped: number;
    stale: number;
    paused: boolean;
    outage: boolean;
    spread?: number;
  };
  route?: LatLng[];
  stops: TripStop[];
  intel: TripIntel;
  expiresAt: number;
};
export type SnapshotRider = Member &
  RiderState & {
    distanceToLeaderM?: number;
    distanceToTailM?: number;
  };
export type SocketError = { type: "ERROR"; status: number; message: string };
export type ServerMessage = Snapshot | SocketEvent | SocketError;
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
export const FRESH_MS = 20_000;
// A short app switch can quiet phone heartbeats. Allow 90 s before lost contact.
export const SIGNAL_MS = 90_000;
export const STOP_MS = 60_000;
export const ESCALATION_MS = 90_000;
export const LAG_MS = 15_000;
export const ROUTE_DEVIATION_MS = 30_000;
export const GROUP_PAUSE_MS = 20_000;
export const GROUP_PAUSE_DISTANCE_M = 100;
export const LAG_THRESHOLD_M = 1000;
export const MOVING_SPEED_KPH = 2;
export const TRAFFIC_SLOW_RATIO = 1.15;
export const TRAFFIC_JAM_RATIO = 1.5;
export const TRAFFIC_REFRESH_MS = 60_000;
export const STOPPED_AHEAD_MS = 10_000;
export const STOPPED_AHEAD_RANGE_M = 1_000;
export type LatLng = [number, number];
export type DemoMode =
  | "crash"
  | "skid"
  | "deviation"
  | "outage"
  | "ride"
  | "traffic"
  | "stop"
  | "lag"
  | "lost"
  | "help"
  | "ack"
  | "break"
  | "incident";
export type Rider = Snapshot["riders"][number];
