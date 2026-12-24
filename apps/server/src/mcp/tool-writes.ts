import { CurrentCaller } from "@mai/api/caller";
import type { ToolRefused } from "@mai/api/mcp/errors";
import { Clock, Effect, Option, Ref, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { Secrets } from "../services/secrets.ts";
import { PendingActivity, UndoOperation, Writes } from "../services/writes.ts";
import { refuse } from "./owner-day.ts";

const IdempotencyRetentionMillis = 24 * 60 * 60 * 1000;

const IdempotencyRow = Schema.Struct({
  tool: Schema.String,
  requestHash: Schema.String,
  response: Schema.String,
});

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
);

export interface OnceOptions<A> {
  readonly tool: string;
  readonly params: { readonly idempotencyKey: string };
  readonly success: Schema.Codec<A, unknown>;
}

const _requestHash = Effect.fnUntraced(function* (options: {
  readonly tool: string;
  readonly params: unknown;
}) {
  const secrets = yield* Secrets;
  const encodedParams = yield* encodeJson(options.params).pipe(Effect.orDie);
  return yield* secrets.hash(`${options.tool}\u0000${encodedParams}`);
});

export const runOnce =
  <A extends { readonly replayed: boolean }>(options: OnceOptions<A>) =>
  <E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const caller = yield* CurrentCaller;
      const now = yield* Clock.currentTimeMillis;
      yield* sql`
        DELETE FROM mai_server_mcp_idempotency
        WHERE created_at <= ${now - IdempotencyRetentionMillis}
      `.pipe(Effect.orDie);
      const existing = yield* SqlSchema.findOneOption({
        Request: Schema.Struct({}),
        Result: IdempotencyRow,
        execute: () => sql`
          SELECT tool, request_hash AS requestHash, response
          FROM mai_server_mcp_idempotency
          WHERE principal_id = ${caller.id}
            AND idempotency_key = ${options.params.idempotencyKey}
        `,
      })({}).pipe(Effect.orDie);
      if (Option.isNone(existing)) {
        return yield* effect;
      }
      if (
        existing.value.tool !== options.tool ||
        existing.value.requestHash !== (yield* _requestHash(options))
      ) {
        return yield* refuse({
          reason: "idempotency-key-reused",
          message:
            "This idempotencyKey was already used for a different call in the last 24 hours. Use a new key for a new action; reuse a key only to retry the exact same call.",
        });
      }
      const stored = yield* Schema.decodeEffect(
        Schema.fromJsonString(options.success)
      )(existing.value.response).pipe(Effect.orDie);
      return { ...stored, replayed: true };
    });

export interface ToolWrite<A, D, R, R2> {
  readonly tool: string;
  readonly idempotencyKey: string;
  readonly params: unknown;
  readonly payload?: unknown;
  readonly success: Schema.Codec<A, unknown>;
  readonly write: Effect.Effect<D, ToolRefused, R>;
  readonly respond: (options: {
    readonly result: D;
    readonly activityId: number;
  }) => Effect.Effect<A, ToolRefused, R2>;
}

export const runToolWrite = <
  A extends { readonly replayed: boolean },
  D,
  R,
  R2,
>(
  options: ToolWrite<A, D, R, R2>
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const writes = yield* Writes;
    const caller = yield* CurrentCaller;
    const now = yield* Clock.currentTimeMillis;
    const responseJson = Schema.fromJsonString(options.success);
    const requestHash = yield* _requestHash(options);
    const captured = yield* Ref.make(Option.none<A>());
    yield* writes
      .run({
        operation:
          options.tool === "undo" ? UndoOperation : `Mcp.${options.tool}`,
        payload: options.payload ?? options.params,
        effect: Effect.gen(function* () {
          const pending = yield* PendingActivity;
          const result = yield* options.write;
          const response = yield* options.respond({
            result,
            activityId: Option.getOrElse(pending, () => 0),
          });
          const encoded = yield* Schema.encodeEffect(responseJson)(
            response
          ).pipe(Effect.orDie);
          yield* sql`
            INSERT INTO mai_server_mcp_idempotency ${sql.insert({
              principal_id: caller.id,
              idempotency_key: options.idempotencyKey,
              tool: options.tool,
              request_hash: requestHash,
              response: encoded,
              created_at: now,
            })}
          `;
          yield* Ref.set(captured, Option.some(response));
          return result;
        }),
      })
      .pipe(
        Effect.catchTags({
          SqlError: () =>
            Effect.fail(
              refuse({
                reason: "server-busy",
                message:
                  "The server could not save the change. Retry with the same idempotencyKey.",
              })
            ),
          WriteFailed: () =>
            Effect.fail(
              refuse({
                reason: "server-busy",
                message:
                  "The server could not save the change. Retry with the same idempotencyKey.",
              })
            ),
        })
      );
    const response = yield* Ref.get(captured);
    return yield* Option.match(response, {
      onNone: () => Effect.die("A write tool committed without a response."),
      onSome: Effect.succeed,
    });
  });
