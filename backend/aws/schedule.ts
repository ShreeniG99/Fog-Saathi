import { SendMessageBatchCommand } from "@aws-sdk/client-sqs";
import { runtime } from "./runtime.ts";

// EventBridge timer: find ACTIVE rides, then fan them out to SQS for retry-safe ticking.
export const handler = async () => {
  const { store, sqs } = runtime();
  const queue = process.env.TICK_QUEUE_URL;
  if (!queue) throw new Error("TICK_QUEUE_URL is not set.");
  const now = Math.floor(Date.now() / 1000);
  const ids = await store.activeTripIds(now);
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10);
    await sqs.send(
      new SendMessageBatchCommand({
        QueueUrl: queue,
        Entries: chunk.map((tripId, index) => ({
          Id: String(index),
          MessageBody: JSON.stringify({ tripId }),
        })),
      }),
    );
  }
  return { activeTrips: ids.length };
};
