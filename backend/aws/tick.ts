import { Problem } from "../domain/errors.ts";
import { runtime } from "./runtime.ts";

type SqsEvent = {
  Records?: { messageId: string; body: string }[];
};

// SQS consumer: one ride check per message. Failed messages retry, then go to the DLQ.
export const handler = async (event: SqsEvent) => {
  const failures: { itemIdentifier: string }[] = [];
  for (const record of event.Records ?? []) {
    try {
      const body = JSON.parse(record.body || "{}");
      if (typeof body.tripId === "string" && body.tripId) {
        await runtime().app.tick(body.tripId);
      }
    } catch (e) {
      const status = e instanceof Problem ? e.status : 0;
      if (status === 404 || status === 410) continue;
      console.error(
        "Ride tick failed",
        e instanceof Error ? e.name : "Unknown",
      );
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
};
