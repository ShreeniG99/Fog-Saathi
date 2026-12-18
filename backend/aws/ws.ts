import { errorResult } from "../service/app.ts";
import { runtime } from "./runtime.ts";

type WsEvent = {
  body?: string;
  queryStringParameters?: Record<string, string | undefined>;
  requestContext?: { connectionId?: string };
};

// $connect: validate the one-use ticket and bind this connection id.
export const connect = async (event: WsEvent) => {
  try {
    const ticket = event.queryStringParameters?.ticket ?? "";
    const connectionId = event.requestContext?.connectionId ?? "";
    await runtime().app.connect(ticket, connectionId);
    return { statusCode: 200 };
  } catch {
    return { statusCode: 401, body: "Invalid socket ticket." };
  }
};

// $disconnect: remove the connection record. Tracking state is kept for signal-loss checks.
export const disconnect = async (event: WsEvent) => {
  const connectionId = event.requestContext?.connectionId;
  if (connectionId) await runtime().store.take(connectionId).catch(() => {});
  return { statusCode: 200 };
};

// $default: route client actions (getSnapshot, heartbeat, locationUpdate, motionEvent).
export const message = async (event: WsEvent) => {
  const connectionId = event.requestContext?.connectionId ?? "";
  let data: unknown;
  try {
    data = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400 };
  }
  try {
    await runtime().app.message(connectionId, data);
  } catch (e) {
    const { status, message } = errorResult(e);
    await runtime()
      .transport.push(connectionId, { type: "ERROR", status, message })
      .catch(() => {});
  }
  return { statusCode: 200 };
};
