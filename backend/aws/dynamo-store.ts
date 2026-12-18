import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Socket, Store, Trip } from "../data/store.ts";

// Single-table layout:
//   TRIP#<id> / RIDE            ride document (versioned)
//   TRIP#<id> / CONN#<connId>   member connection link (for list by ride)
//   CONN#<connId> / META        connection identity (for lookup)
//   TICKET#<hash> / META        one-use WebSocket ticket
// TTL is set from expiresAt (epoch seconds) on every item.

const tableName = () => process.env.TABLE_NAME || "FogSaathi";
const seconds = (ms: number) => Math.floor(ms / 1000);
const isConditionalFailure = (e: unknown) =>
  (e as { name?: string })?.name === "ConditionalCheckFailedException";

export class DynamoStore implements Store {
  readonly doc: DynamoDBDocumentClient;
  readonly table: string;

  constructor(client = new DynamoDBClient({}), table = tableName()) {
    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
    this.table = table;
  }

  private rideKey(tripId: string) {
    return { pk: `TRIP#${tripId}`, sk: "RIDE" };
  }

  private connectionKey(connectionId: string) {
    return { pk: `CONN#${connectionId}`, sk: "META" };
  }

  private ticketId(connectionId: string) {
    return connectionId.startsWith("ticket:")
      ? connectionId.slice("ticket:".length)
      : undefined;
  }

  async load(id: string): Promise<Trip | undefined> {
    const out = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: this.rideKey(id),
        ConsistentRead: true,
      }),
    );
    if (!out.Item?.doc) return undefined;
    return JSON.parse(String(out.Item.doc)) as Trip;
  }

  async commit(before: Trip | undefined, after: Trip): Promise<boolean> {
    const now = Date.now();
    const base = {
      ...this.rideKey(after.tripId),
      version: after.version,
      expiresAt: after.expiresAt,
      ttl: Math.max(after.expiresAt, seconds(now)),
      gsi1pk: `STATUS#${after.status}`,
      gsi1sort: after.expiresAt,
      doc: JSON.stringify(after),
    };
    try {
      if (!before) {
        await this.doc.send(
          new PutCommand({
            TableName: this.table,
            Item: base,
            ConditionExpression: "attribute_not_exists(pk)",
          }),
        );
      } else {
        await this.doc.send(
          new UpdateCommand({
            TableName: this.table,
            Key: this.rideKey(after.tripId),
            ConditionExpression: "attribute_exists(pk) AND #v = :before",
            UpdateExpression:
              "SET #v = :after, expiresAt = :exp, #ttl = :ttl, gsi1pk = :gpk, gsi1sort = :gsk, doc = :doc",
            ExpressionAttributeNames: {
              "#v": "version",
              "#ttl": "ttl",
            },
            ExpressionAttributeValues: {
              ":before": before.version,
              ":after": after.version,
              ":exp": after.expiresAt,
              ":ttl": Math.max(after.expiresAt, seconds(now)),
              ":gpk": `STATUS#${after.status}`,
              ":gsk": after.expiresAt,
              ":doc": JSON.stringify(after),
            },
          }),
        );
      }
      return true;
    } catch (e) {
      if (isConditionalFailure(e)) return false;
      throw e;
    }
  }

  async bind(s: Socket): Promise<void> {
    const ticketId = this.ticketId(s.connectionId);
    if (ticketId) {
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: {
            pk: `TICKET#${ticketId}`,
            sk: "META",
            tripId: s.tripId,
            participantId: s.participantId,
            connectionId: s.connectionId,
            expiresAt: s.expiresAt,
            ttl: Math.max(s.expiresAt, seconds(Date.now())),
          },
        }),
      );
      return;
    }
    const ttl = Math.max(s.expiresAt, seconds(Date.now()));
    await this.doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [this.table]: [
            {
              PutRequest: {
                Item: {
                  ...this.connectionKey(s.connectionId),
                  tripId: s.tripId,
                  participantId: s.participantId,
                  connectionId: s.connectionId,
                  expiresAt: s.expiresAt,
                  ttl,
                },
              },
            },
            {
              PutRequest: {
                Item: {
                  pk: `TRIP#${s.tripId}`,
                  sk: `CONN#${s.connectionId}`,
                  connectionId: s.connectionId,
                  participantId: s.participantId,
                  expiresAt: s.expiresAt,
                  ttl,
                },
              },
            },
          ],
        },
      }),
    );
  }

  async lookup(connectionId: string): Promise<Socket | undefined> {
    const ticketId = this.ticketId(connectionId);
    const key = ticketId
      ? { pk: `TICKET#${ticketId}`, sk: "META" }
      : this.connectionKey(connectionId);
    const out = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: key,
        ConsistentRead: true,
      }),
    );
    if (!out.Item) return undefined;
    return {
      tripId: String(out.Item.tripId),
      participantId: String(out.Item.participantId),
      connectionId: String(out.Item.connectionId),
      expiresAt: Number(out.Item.expiresAt),
    };
  }

  async take(connectionId: string): Promise<Socket | undefined> {
    const ticketId = this.ticketId(connectionId);
    if (ticketId) {
      const out = await this.doc.send(
        new DeleteCommand({
          TableName: this.table,
          Key: { pk: `TICKET#${ticketId}`, sk: "META" },
          ReturnValues: "ALL_OLD",
        }),
      );
      const old = out.Attributes;
      return old
        ? {
            tripId: String(old.tripId),
            participantId: String(old.participantId),
            connectionId: String(old.connectionId),
            expiresAt: Number(old.expiresAt),
          }
        : undefined;
    }
    const out = await this.doc.send(
      new DeleteCommand({
        TableName: this.table,
        Key: this.connectionKey(connectionId),
        ReturnValues: "ALL_OLD",
      }),
    );
    const old = out.Attributes;
    if (!old) return undefined;
    await this.doc.send(
      new BatchWriteCommand({
        RequestItems: {
          [this.table]: [
            {
              DeleteRequest: {
                Key: {
                  pk: `TRIP#${old.tripId}`,
                  sk: `CONN#${connectionId}`,
                },
              },
            },
          ],
        },
      }),
    );
    return {
      tripId: String(old.tripId),
      participantId: String(old.participantId),
      connectionId: String(old.connectionId),
      expiresAt: Number(old.expiresAt),
    };
  }

  async list(tripId: string): Promise<Socket[]> {
    const out = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `TRIP#${tripId}`,
          ":prefix": "CONN#",
        },
        ConsistentRead: true,
      }),
    );
    return (out.Items ?? []).map((item) => ({
      tripId,
      participantId: String(item.participantId ?? ""),
      connectionId: String(item.connectionId),
      expiresAt: Number(item.expiresAt),
    }));
  }

  // Used by the schedule Lambda to find ACTIVE rides through the GSI.
  async activeTripIds(nowSec: number): Promise<string[]> {
    const out = await this.doc.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: "ActiveRidesIndex",
        KeyConditionExpression: "gsi1pk = :status AND gsi1sort > :now",
        ExpressionAttributeValues: {
          ":status": "STATUS#ACTIVE",
          ":now": nowSec,
        },
      }),
    );
    return (out.Items ?? [])
      .map((item) => String(item.pk ?? ""))
      .filter((pk) => pk.startsWith("TRIP#"))
      .map((pk) => pk.slice("TRIP#".length));
  }

  // DynamoDB TTL deletes expired rides, sockets and tickets.
  cleanup() {}
}
