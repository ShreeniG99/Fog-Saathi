import { errorResult, parse } from "../service/app.ts";
import { runtime } from "./runtime.ts";

type HttpEvent = {
  rawPath?: string;
  requestContext?: { http?: { method?: string } };
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
};

const json = (status: number, body: unknown) => ({
  statusCode: status,
  headers: {
    "content-type": "application/json",
    "cache-control": "no-store",
  },
  body: JSON.stringify(body),
});

// HTTP API (payload format 2.0) proxy. All /api/* routes reach the same App.
export const handler = async (event: HttpEvent) => {
  const method = event.requestContext?.http?.method ?? "GET";
  const path = event.rawPath ?? "/";
  if (method === "OPTIONS") return { statusCode: 204, body: "" };
  try {
    const raw = event.isBase64Encoded && event.body
      ? Buffer.from(event.body, "base64").toString("utf8")
      : (event.body ?? "");
    const body = parse(raw);
    const auth =
      event.headers?.authorization ?? event.headers?.Authorization ?? "";
    const result = await runtime().app.api(method, path, auth, body);
    return json(200, result);
  } catch (e) {
    const { status, message } = errorResult(e);
    return json(status, { status, message });
  }
};
