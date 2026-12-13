import { CredentialId } from "@mai/api/caller";
import { Forbidden, ServerFailure } from "@mai/api/errors";
import {
  NotificationData,
  WriteConfirmationCategory,
} from "@mai/api/notifications";
import type {
  AndroidChannelId,
  NotificationCategoryId,
} from "@mai/api/notifications";
import { ExpoPushToken, PushDevice, PushPlatform } from "@mai/api/push";
import { PushDevices } from "@mai/api/services/push-devices";
import {
  Array,
  Clock,
  Config,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Schedule,
  Schema,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { pushText } from "../activity/push-text.ts";
import { Activities } from "./activity.ts";
import { ActiveCaller } from "./active-caller.ts";
import { Alarms, wakeBy } from "./alarms.ts";
import { firstNumberOrNull } from "./sql-values.ts";
import type { WriteHook } from "./writes.ts";

export const ExpoSendUrl = "https://exp.host/--/api/v2/push/send";
export const ExpoReceiptsUrl = "https://exp.host/--/api/v2/push/getReceipts";

const SendBatchSize = 100;
const ReceiptBatchSize = 1000;
export const ReceiptDelayMillis = 15 * 60 * 1000;
const ReceiptRetentionMillis = 24 * 60 * 60 * 1000;
const PushTimeout = Duration.seconds(10);

export class PushConfig extends Context.Service<
  PushConfig,
  { readonly accessToken: Option.Option<Redacted.Redacted<string>> }
>()("@mai/server/PushConfig") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const configured = yield* Config.option(
        Config.Redacted("EXPO_ACCESS_TOKEN")
      );
      return {
        accessToken: Option.filter(
          configured,
          (token) => Redacted.value(token).trim() !== ""
        ),
      };
    })
  );
}

export interface PushMessage {
  readonly title: string;
  readonly body: string;
  readonly data: NotificationData;
  readonly categoryId: NotificationCategoryId;
  readonly channelId: AndroidChannelId;
  readonly collapseId?: string;
  readonly ttlSeconds?: number;
}

const ExpoError = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
});

const ErrorDetails = Schema.optional(
  Schema.NullOr(Schema.Struct({ error: Schema.optional(Schema.String) }))
);

const Ticket = Schema.Union([
  Schema.Struct({ status: Schema.Literal("ok"), id: Schema.String }),
  Schema.Struct({
    status: Schema.Literal("error"),
    message: Schema.String,
    details: ErrorDetails,
  }),
]);

const SendResponse = Schema.Struct({
  data: Schema.optional(Schema.Array(Ticket)),
  errors: Schema.optional(Schema.Array(ExpoError)),
});

const Receipt = Schema.Union([
  Schema.Struct({ status: Schema.Literal("ok") }),
  Schema.Struct({
    status: Schema.Literal("error"),
    message: Schema.String,
    details: ErrorDetails,
  }),
]);

const ReceiptsResponse = Schema.Struct({
  data: Schema.optional(Schema.Record(Schema.String, Receipt)),
  errors: Schema.optional(Schema.Array(ExpoError)),
});

const DeviceRow = Schema.Struct({
  expoPushToken: ExpoPushToken,
  credentialId: CredentialId,
  platform: PushPlatform,
  deviceName: Schema.String,
  registeredAt: Schema.Int,
});

const TicketRow = Schema.Struct({
  ticketId: Schema.String,
  expoPushToken: Schema.String,
  sentAt: Schema.Int,
});

const encodeData = Schema.encodeUnknownEffect(NotificationData);

export class Push extends Context.Service<
  Push,
  {
    readonly sendToAll: (message: PushMessage) => Effect.Effect<void>;
    readonly checkReceipts: Effect.Effect<void>;
    readonly nextReceiptCheckAt: Effect.Effect<Option.Option<number>>;
    readonly activeDevices: Effect.Effect<readonly PushDevice[], SqlError>;
  }
>()("@mai/server/Push") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const alarms = yield* Alarms;
      const config = yield* PushConfig;
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest((request) =>
          request.pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.setHeader("accept-encoding", "gzip, deflate"),
            Option.match(config.accessToken, {
              onNone: () => (same: HttpClientRequest.HttpClientRequest) => same,
              onSome: (token) =>
                HttpClientRequest.bearerToken(Redacted.value(token)),
            })
          )
        ),
        HttpClient.retryTransient({
          times: 2,
          schedule: Schedule.exponential("500 millis"),
        })
      );

      const removeDevice = (token: string) =>
        sql`DELETE FROM mai_server_push_devices WHERE expo_push_token = ${token}`;

      const activeDevices = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        yield* sql`
          DELETE FROM mai_server_push_devices
          WHERE credential_id NOT IN (
            SELECT id FROM mai_server_credentials
            WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ${now})
          )
        `;
        const rows = yield* SqlSchema.findAll({
          Request: Schema.Struct({}),
          Result: DeviceRow,
          execute: () => sql`
            SELECT expo_push_token AS expoPushToken, credential_id AS credentialId,
              platform, device_name AS deviceName, registered_at AS registeredAt
            FROM mai_server_push_devices ORDER BY registered_at
          `,
        })({}).pipe(Effect.catchTag("SchemaError", Effect.die));
        return rows.map(
          (row) =>
            new PushDevice({
              ...row,
            })
        );
      });

      const postJson = <S extends Schema.Top>({
        url,
        body,
        schema,
      }: {
        readonly url: string;
        readonly body: unknown;
        readonly schema: S;
      }) =>
        HttpClientRequest.post(url).pipe(
          HttpClientRequest.bodyJson(body),
          Effect.flatMap(client.execute),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
          Effect.timeout(PushTimeout)
        );

      const sendBatch = (
        messages: readonly (PushMessage & { readonly to: string })[]
      ) =>
        Effect.gen(function* () {
          const body = yield* Effect.forEach(messages, (message) =>
            encodeData(message.data).pipe(
              Effect.map((data) => ({
                to: message.to,
                title: message.title,
                body: message.body,
                data,
                categoryId: message.categoryId,
                channelId: message.channelId,
                sound: "default",
                priority: "high",
                ...(message.collapseId === undefined
                  ? {}
                  : {
                      collapseId: message.collapseId,
                      tag: message.collapseId,
                    }),
                ...(message.ttlSeconds === undefined
                  ? {}
                  : { ttl: message.ttlSeconds }),
              }))
            )
          );
          const response = yield* postJson({
            url: ExpoSendUrl,
            body,
            schema: SendResponse,
          });
          if (
            response.errors !== undefined &&
            Array.isReadonlyArrayNonEmpty(response.errors)
          ) {
            yield* Effect.logWarning(
              "Expo refused a push request",
              response.errors.map((error) => error.code).join(", ")
            );
          }
          const now = yield* Clock.currentTimeMillis;
          yield* Effect.forEach(
            response.data ?? [],
            (ticket, index) => {
              const to = messages[index]?.to;
              if (to === undefined) {
                return Effect.void;
              }
              if (ticket.status === "ok") {
                return sql`
                  INSERT OR REPLACE INTO mai_server_push_tickets ${sql.insert({
                    ticket_id: ticket.id,
                    expo_push_token: to,
                    sent_at: now,
                  })}
                `.pipe(Effect.asVoid);
              }
              return ticket.details?.error === "DeviceNotRegistered"
                ? removeDevice(to).pipe(Effect.asVoid)
                : Effect.logWarning(
                    "Expo did not accept a push",
                    ticket.details?.error ?? ticket.message
                  );
            },
            { discard: true }
          );
          if (response.data?.some((ticket) => ticket.status === "ok")) {
            yield* wakeBy(now + ReceiptDelayMillis).pipe(
              Effect.provideService(Alarms, alarms),
              Effect.provideService(SqlClient.SqlClient, sql)
            );
          }
        });

      const sendToAll = (message: PushMessage) =>
        Effect.gen(function* () {
          const devices = yield* activeDevices;
          const messages = devices.map((device) => ({
            ...message,
            to: device.expoPushToken,
          }));
          yield* Effect.forEach(
            Array.chunksOf(messages, SendBatchSize),
            sendBatch,
            { discard: true }
          );
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning("A push could not be sent", error)
          )
        );

      const checkReceipts = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        yield* sql`
          DELETE FROM mai_server_push_tickets
          WHERE sent_at <= ${now - ReceiptRetentionMillis}
        `;
        const due = yield* SqlSchema.findAll({
          Request: Schema.Struct({ before: Schema.Int }),
          Result: TicketRow,
          execute: ({ before }) => sql`
            SELECT ticket_id AS ticketId, expo_push_token AS expoPushToken,
              sent_at AS sentAt
            FROM mai_server_push_tickets WHERE sent_at <= ${before}
            ORDER BY sent_at
          `,
        })({ before: now - ReceiptDelayMillis }).pipe(
          Effect.catchTag("SchemaError", Effect.die)
        );
        yield* Effect.forEach(
          Array.chunksOf(due, ReceiptBatchSize),
          (tickets) =>
            Effect.gen(function* () {
              const response = yield* postJson({
                url: ExpoReceiptsUrl,
                body: { ids: tickets.map((ticket) => ticket.ticketId) },
                schema: ReceiptsResponse,
              });
              const receipts = response.data ?? {};
              yield* Effect.forEach(
                tickets,
                (ticket) => {
                  const receipt = receipts[ticket.ticketId];
                  if (receipt === undefined) {
                    return Effect.void;
                  }
                  const forget = sql`
                    DELETE FROM mai_server_push_tickets
                    WHERE ticket_id = ${ticket.ticketId}
                  `.pipe(Effect.asVoid);
                  if (receipt.status === "ok") {
                    return forget;
                  }
                  const remove =
                    receipt.details?.error === "DeviceNotRegistered"
                      ? removeDevice(ticket.expoPushToken).pipe(Effect.asVoid)
                      : Effect.logWarning(
                          "Expo could not deliver a push",
                          receipt.details?.error ?? receipt.message
                        );
                  return Effect.andThen(remove, forget);
                },
                { discard: true }
              );
            }),
          { discard: true }
        );
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Push receipts could not be checked", error)
        )
      );

      const nextReceiptCheckAt = firstNumberOrNull(
        sql`SELECT MIN(sent_at) AS value FROM mai_server_push_tickets`
      ).pipe(
        Effect.map((sentAt) =>
          Option.map(
            Option.fromNullishOr(sentAt),
            (at) => at + ReceiptDelayMillis
          )
        ),
        Effect.catchTag("SqlError", () => Effect.succeed(Option.none<number>()))
      );

      return Push.of({
        sendToAll,
        checkReceipts,
        nextReceiptCheckAt,
        activeDevices,
      });
    })
  );
}

export const makeWriteConfirmationHook = Effect.gen(function* () {
  const push = yield* Push;
  const activities = yield* Activities;
  const hook: WriteHook = {
    name: "push-write-confirmation",
    inTransaction: () => Effect.void,
    afterCommit: (write) =>
      write.caller.kind === "session"
        ? Effect.void
        : activities.find(write.revision).pipe(
            Effect.flatMap(
              Option.match({
                onNone: () => Effect.void,
                onSome: (entry) => {
                  const text = pushText(entry);
                  return push.sendToAll({
                    title: text.title,
                    body: text.body,
                    categoryId: WriteConfirmationCategory,
                    channelId: "activity",
                    data: {
                      _tag: "WriteConfirmation",
                      version: 1,
                      activityId: entry.id,
                      operation: entry.operation,
                      actor: entry.actor,
                      summary: entry.summary,
                    },
                  });
                },
              })
            ),
            Effect.catch((error) =>
              Effect.logWarning("A write confirmation was not sent", error)
            )
          ),
  };
  return hook;
});

const _failure = (error: SqlError) =>
  Effect.logError("A push device operation failed", error).pipe(
    Effect.andThen(
      Effect.fail(
        new ServerFailure({ message: "The server could not save the device." })
      )
    )
  );

export const PushDevicesLayer = Layer.effect(
  PushDevices,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const push = yield* Push;
    const sessionOnly = Effect.gen(function* () {
      const caller = yield* ActiveCaller;
      if (Option.isNone(caller) || caller.value.kind !== "session") {
        return yield* new Forbidden({
          message: "Only a signed-in session registers push devices.",
          requiredScope: "admin",
        });
      }
      return caller.value;
    });
    return PushDevices.of({
      register: ({ input }) =>
        Effect.gen(function* () {
          const caller = yield* sessionOnly;
          const now = yield* Clock.currentTimeMillis;
          yield* sql`
            INSERT INTO mai_server_push_devices ${sql.insert({
              expo_push_token: input.expoPushToken,
              credential_id: caller.id,
              platform: input.platform,
              device_name: input.deviceName,
              registered_at: now,
            })}
            ON CONFLICT(expo_push_token) DO UPDATE SET
              credential_id = excluded.credential_id,
              platform = excluded.platform,
              device_name = excluded.device_name,
              registered_at = excluded.registered_at
          `;
          return new PushDevice({
            expoPushToken: input.expoPushToken,
            credentialId: caller.id,
            platform: input.platform,
            deviceName: input.deviceName,
            registeredAt: now,
          });
        }).pipe(Effect.catchTag("SqlError", _failure)),
      unregister: ({ input }) =>
        Effect.gen(function* () {
          yield* sessionOnly;
          yield* sql`
            DELETE FROM mai_server_push_devices
            WHERE expo_push_token = ${input.expoPushToken}
          `;
        }).pipe(Effect.catchTag("SqlError", _failure)),
      list: () =>
        push.activeDevices.pipe(Effect.catchTag("SqlError", _failure)),
    });
  })
);
