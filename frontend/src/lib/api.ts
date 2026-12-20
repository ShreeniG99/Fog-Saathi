import type {
  InvitePreview,
  Session,
  Snapshot,
  DemoMode,
} from "../../../shared/contract.ts";

const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

export class ApiProblem extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  token?: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiProblem(0, "No connection. Check your internet and try again.");
  }
  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new ApiProblem(res.status, "Something went wrong. Please try again.");
  }
  if (!res.ok) {
    throw new ApiProblem(
      data?.status ?? res.status,
      data?.message ?? "Something went wrong. Please try again.",
    );
  }
  return data as T;
}

export type ContactInput = { contact?: string; consent?: boolean };

export const api = {
  createTrip: (
    input: { tripName: string; organizerName: string; destination?: string } & ContactInput,
  ) => call<Session & { inviteCode: string }>("POST", "/api/v1/trips", input),

  createDemo: () => call<Session & { inviteCode: string }>("POST", "/api/v1/demo", {}),

  previewInvite: (code: string) =>
    call<InvitePreview>("GET", `/api/v1/invitations/${encodeURIComponent(code)}`),

  join: (code: string, input: { name: string } & ContactInput) =>
    call<Session>("POST", `/api/v1/invitations/${encodeURIComponent(code)}/join`, input),

  getTrip: (tripId: string, token: string) =>
    call<Snapshot>("GET", `/api/v1/trips/${tripId}`, undefined, token),

  ticket: (tripId: string, token: string) =>
    call<{ ticket: string }>("POST", `/api/v1/trips/${tripId}/ticket`, {}, token),

  /** Trip actions that return the updated snapshot. */
  act: (tripId: string, token: string, action: TripAction, body: object = {}) =>
    call<Snapshot>("POST", `/api/v1/trips/${tripId}/${action}`, body, token),

  leave: (tripId: string, token: string) =>
    call<{ left: true }>("POST", `/api/v1/trips/${tripId}/leave`, {}, token),

  simulate: (tripId: string, token: string, mode: DemoMode) =>
    call<Snapshot>("POST", `/api/v1/trips/${tripId}/simulate`, { mode }, token),
};

export type TripAction =
  | "start"
  | "end"
  | "ready"
  | "help"
  | "stop-sharing"
  | "stops"
  | `stops/${string}/remove`
  | `alerts/${string}/acknowledge`;
