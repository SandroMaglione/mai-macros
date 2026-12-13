import { Caller, CurrentCaller } from "@mai/api/caller";
import { WriteFailed } from "@mai/api/errors";
import { Revision } from "@mai/api/http/api";
import { Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { Revisions } from "./revisions.ts";
import { Sockets } from "./sockets.ts";

export class CommittedWrite extends Schema.Class<CommittedWrite>(
  "CommittedWrite"
)({
  caller: Caller,
  operation: Schema.String,
  payload: Schema.Unknown,
  revision: Revision,
}) {}

export interface WriteHook {
  readonly name: string;
  readonly inTransaction: (
    write: CommittedWrite
  ) => Effect.Effect<void, SqlError>;
  readonly afterCommit: (write: CommittedWrite) => Effect.Effect<void>;
}

export class WriteHooks extends Context.Service<
  WriteHooks,
  readonly WriteHook[]
>()("@mai/server/WriteHooks") {
  static readonly notifySockets = Layer.effect(
    this,
    Effect.gen(function* () {
      const sockets = yield* Sockets;
      return [
        {
          name: "notify-sockets",
          inTransaction: () => Effect.void,
          afterCommit: (write: CommittedWrite) =>
            sockets.broadcast(write.revision),
        },
      ];
    })
  );
}

const ChangesRow = Schema.Struct({ changes: Schema.Number });

export class Writes extends Context.Service<
  Writes,
  {
    readonly run: <A, E, R>(write: {
      readonly operation: string;
      readonly payload: unknown;
      readonly effect: Effect.Effect<A, E, R>;
    }) => Effect.Effect<A, E | WriteFailed, R | CurrentCaller>;
  }
>()("@mai/server/Writes") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const revisions = yield* Revisions;
      const hooks = yield* WriteHooks;
      const totalChanges = SqlSchema.findOne({
        Request: Schema.Struct({}),
        Result: ChangesRow,
        execute: () => sql`SELECT total_changes() AS changes`,
      })({}).pipe(
        Effect.map((row) => row.changes),
        Effect.catchTags({
          NoSuchElementError: Effect.die,
          SchemaError: Effect.die,
        })
      );
      return Writes.of({
        run: ({ operation, payload, effect }) =>
          Effect.gen(function* () {
            const caller = yield* CurrentCaller;
            const committed = yield* sql.withTransaction(
              Effect.gen(function* () {
                const before = yield* totalChanges;
                const value = yield* effect;
                const after = yield* totalChanges;
                if (after === before) {
                  return { value, write: Option.none<CommittedWrite>() };
                }
                const revision = yield* revisions.bump;
                const write = new CommittedWrite({
                  caller,
                  operation,
                  payload,
                  revision,
                });
                yield* Effect.forEach(
                  hooks,
                  (hook) => hook.inTransaction(write),
                  { discard: true }
                );
                return { value, write: Option.some(write) };
              })
            );
            yield* Effect.forEach(
              Option.toArray(committed.write),
              (write) =>
                Effect.forEach(hooks, (hook) => hook.afterCommit(write), {
                  discard: true,
                }),
              { discard: true }
            );
            return committed.value;
          }).pipe(
            Effect.catchIf(
              (error): error is SqlError => error instanceof SqlError,
              (error) =>
                Effect.logError("A write could not be committed", error).pipe(
                  Effect.andThen(
                    Effect.fail(
                      new WriteFailed({
                        message: "The server could not save the change.",
                      })
                    )
                  )
                )
            )
          ),
      });
    })
  );
}
