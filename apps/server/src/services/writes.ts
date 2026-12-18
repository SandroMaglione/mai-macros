import { Caller, CurrentCaller } from "@mai/api/caller";
import { Forbidden, WriteFailed } from "@mai/api/errors";
import { Revision } from "@mai/api/http/api";
import { Array, Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { agentWriteViolations } from "./agent-policy.ts";
import { Revisions } from "./revisions.ts";
import { RowCapture } from "./row-capture.ts";
import { Sockets } from "./sockets.ts";

export class CommittedWrite extends Schema.Class<CommittedWrite>(
  "CommittedWrite"
)({
  caller: Caller,
  operation: Schema.String,
  payload: Schema.Unknown,
  result: Schema.Unknown,
  revision: Revision,
  captured: Schema.Boolean.annotate({
    description:
      "The write's row changes were recorded, so it can be undone. False for an import.",
  }),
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

export const PendingActivity = Context.Reference<Option.Option<number>>(
  "@mai/server/PendingActivity",
  { defaultValue: () => Option.none() }
);

export const UndoOperation = "ActivityLog.undo";

const ChangesRow = Schema.Struct({ changes: Schema.Number });

export interface WriteRequest<A, E, R> {
  readonly operation: string;
  readonly payload: unknown;
  readonly effect: Effect.Effect<A, E, R>;
  readonly capture?: boolean;
}

export class Writes extends Context.Service<
  Writes,
  {
    readonly run: <A, E, R>(
      write: WriteRequest<A, E, R>
    ) => Effect.Effect<A, E | WriteFailed, R | CurrentCaller>;
    readonly runRpc: <A, E, R>(
      write: WriteRequest<A, E, R>
    ) => Effect.Effect<A, E | WriteFailed | Forbidden, R | CurrentCaller>;
  }
>()("@mai/server/Writes") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const revisions = yield* Revisions;
      const hooks = yield* WriteHooks;
      const capture = yield* RowCapture;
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
      const runWith = <A, E, R>({
        operation,
        payload,
        effect,
        capture: captureRows = true,
        agentRules,
      }: WriteRequest<A, E, R> & { readonly agentRules: boolean }) =>
        Effect.gen(function* () {
          const caller = yield* CurrentCaller;
          const committed = yield* sql.withTransaction(
            Effect.gen(function* () {
              const pending = (yield* revisions.current) + 1;
              if (captureRows) {
                yield* capture.start(pending);
              }
              const before = yield* totalChanges;
              const value = yield* effect.pipe(
                Effect.provideService(PendingActivity, Option.some(pending))
              );
              const after = yield* totalChanges;
              if (captureRows) {
                yield* capture.stop;
              }
              if (after === before) {
                return { value, write: Option.none<CommittedWrite>() };
              }
              if (
                agentRules &&
                captureRows &&
                caller.scope === "agent" &&
                operation !== UndoOperation
              ) {
                const violations = yield* agentWriteViolations({
                  caller,
                  activityId: pending,
                  operation,
                });
                if (Array.isReadonlyArrayNonEmpty(violations)) {
                  return yield* new Forbidden({
                    message: `An agent token may change only what it wrote. Refused: ${violations
                      .map((violation) => `${violation.table} ${violation.key}`)
                      .join(", ")}.`,
                    requiredScope: "log",
                  });
                }
              }
              const revision = yield* revisions.bump;
              const write = new CommittedWrite({
                caller,
                operation,
                payload,
                result: value,
                revision,
                captured: captureRows,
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
          Effect.provideService(RowCapture, capture),
          Effect.provideService(SqlClient.SqlClient, sql),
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
        );
      return Writes.of({
        run: (write) =>
          runWith({ ...write, agentRules: false }).pipe(
            Effect.catchIf(
              (error): error is Forbidden => error instanceof Forbidden,
              (error) => Effect.die(error)
            )
          ),
        runRpc: (write) => runWith({ ...write, agentRules: true }),
      });
    })
  );
}
