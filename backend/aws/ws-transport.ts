import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import type { Transport } from "../data/store.ts";

// Pushes socket events through API Gateway WebSocket. Gone connections are removed.
export class ApiGatewayTransport implements Transport {
  constructor(
    private client: ApiGatewayManagementApiClient,
    private onGone?: (connectionId: string) => Promise<unknown>,
  ) {}

  async push(id: string, event: unknown): Promise<void> {
    try {
      await this.client.send(
        new PostToConnectionCommand({
          ConnectionId: id,
          Data: Buffer.from(JSON.stringify(event)),
        }),
      );
    } catch (e) {
      const error = e as {
        name?: string;
        statusCode?: number;
        $metadata?: { httpStatusCode?: number };
      };
      const status = error.statusCode ?? error.$metadata?.httpStatusCode;
      if (status === 410 || error.name === "GoneException") {
        await this.onGone?.(id).catch(() => {});
        return;
      }
      throw e;
    }
  }
}
