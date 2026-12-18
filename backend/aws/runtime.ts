import { SQSClient } from "@aws-sdk/client-sqs";
import { ApiGatewayManagementApiClient } from "@aws-sdk/client-apigatewaymanagementapi";
import { App } from "../service/app.ts";
import { DynamoStore } from "./dynamo-store.ts";
import { ApiGatewayTransport } from "./ws-transport.ts";

// One App per warm Lambda container. Connection state lives in DynamoDB.
let cached: {
  store: DynamoStore;
  transport: ApiGatewayTransport;
  app: App;
  sqs: SQSClient;
} | undefined;

export function runtime() {
  if (cached) return cached;
  const region = process.env.AWS_REGION || "ap-south-1";
  const endpoint = process.env.WS_ENDPOINT;
  if (!endpoint) {
    throw new Error("WS_ENDPOINT is not set.");
  }
  const store = new DynamoStore();
  const client = new ApiGatewayManagementApiClient({ region, endpoint });
  const transport = new ApiGatewayTransport(client, (id) => store.take(id));
  const app = new App(store, transport);
  const sqs = new SQSClient({ region });
  cached = { store, transport, app, sqs };
  return cached;
}
