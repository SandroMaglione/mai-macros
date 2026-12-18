import {
  ActivityActor,
  ActivityEntry,
  ActivityId,
  ActivityNotFound,
  ActivityPage,
  ActivitySummary,
  UndidActivity,
  UndoRefused,
} from "@mai/api/activity";
import type { UndoRefusalReason, UndoState } from "@mai/api/activity";
import { ServerFailure } from "@mai/api/errors";
import { RunReminderActionInput } from "@mai/api/reminders";
import { ActivityLog } from "@mai/api/services/activity-log";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import { ReminderKind } from "@mai/nutrition/reminders";
import { NutritionStore } from "@mai/nutrition/services/store";
import { Array, Clock, Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { summarize } from "../activity/summaries.ts";
import { RowCapture } from "./row-capture.ts";
import type { RowChange } from "./row-capture.ts";
import { ActiveCaller } from "./active-caller.ts";
import { firstNumberOrNull } from "./sql-values.ts";
import { PendingActivity, UndoOperation } from "./writes.ts";
import type { CommittedWrite, WriteHook } from "./writes.ts";

export const UndoRetentionMillis = 30 * 24 * 60 * 60 * 1000;

const DefaultPageSize = 50;

const ActivityRow = Schema.Struct({
  id: ActivityId,
  createdAt: Schema.Int,
  callerId: Schema.String,
  actor: Schema.fromJsonString(ActivityActor),
  operation: Schema.String,
  summary: Schema.fromJsonString(ActivitySummary),
  undoState: Schema.Literals(["available", "import", "expired"]),
  undoesId: Schema.NullOr(ActivityId),
  undoneById: Schema.NullOr(ActivityId),
});
type ActivityRow = typeof ActivityRow.Type;

const encodeActor = Schema.encodeEffect(Schema.fromJsonString(ActivityActor));
const encodeSummary = Schema.encodeEffect(
  Schema.fromJsonString(ActivitySummary)
);

const ForeignKeyViolation = Schema.Struct({
  table: Schema.String,
  rowid: Schema.NullOr(Schema.Number),
  parent: Schema.String,
  fkid: Schema.Number,
});

const EntryIdRow = Schema.Struct({ id: Schema.String });

const _entry = (row: ActivityRow) => {
  const undo: UndoState =
    row.undoneById !== null
      ? { _tag: "Undone", undoneBy: row.undoneById }
      : row.undoState === "available"
        ? { _tag: "UndoAvailable" }
        : { _tag: "UndoUnavailable", reason: row.undoState };
  return new ActivityEntry({
    id: row.id,
    at: row.createdAt,
    actor: row.actor,
    operation: row.operation,
    summary: row.summary,
    undo,
  });
};

export const actorOf = (write: CommittedWrite): ActivityActor => {
  const caller = write.caller;
  const reminderAction =
    write.operation === "Reminders.runAction" && caller.kind === "session"
      ? Schema.decodeUnknownOption(RunReminderActionInput)(write.payload)
      : Option.none();
  const reminderKind = Option.flatMap(reminderAction, (input) =>
    Schema.decodeUnknownOption(ReminderKind)(input.reminderId.split(":")[0])
  );
  if (Option.isSome(reminderAction) && Option.isSome(reminderKind)) {
    return {
      _tag: "ReminderAction",
      credentialId: caller.id,
      name: caller.name,
      reminderKind: reminderKind.value,
      action: reminderAction.value.action._tag,
    };
  }
  return caller.kind === "session"
    ? { _tag: "Session", credentialId: caller.id, name: caller.name }
    : {
        _tag: "Token",
        credentialId: caller.id,
        name: caller.name,
        scope: caller.scope,
      };
};

export interface TouchedRow {
  readonly table: string;
  readonly key: string;
  readonly firstSeq: number;
  readonly lastSeq: number;
  readonly before: string | null;
  readonly after: string | null;
}

export const touchedRows = (
  changes: readonly RowChange[]
): readonly TouchedRow[] =>
  Object.values(
    Array.groupBy(changes, (change) => `${change.table}\u0000${change.key}`)
  ).flatMap((group) => {
    const first = Array.headNonEmpty(group);
    const last = Array.lastNonEmpty(group);
    return first.before === last.after
      ? []
      : [
          {
            table: first.table,
            key: first.key,
            firstSeq: first.seq,
            lastSeq: last.seq,
            before: first.before,
            after: last.after,
          },
        ];
  });

const _refused = ({
  activityId,
  reason,
  message,
  conflicts = [],
}: {
  readonly activityId: ActivityId;
  readonly reason: UndoRefusalReason;
  readonly message: string;
  readonly conflicts?: UndoRefused["conflicts"];
}) => new UndoRefused({ activityId, reason, message, conflicts });

export class Activities extends Context.Service<
  Activities,
  {
    readonly find: (
      id: number
    ) => Effect.Effect<Option.Option<ActivityEntry>, SqlError>;
    readonly hook: WriteHook;
  }
>()("@mai/server/Activities") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const capture = yield* RowCapture;
      const nutrition = yield* NutritionStore;
      const events = yield* EventTrackingStore;

      const columns = sql.literal(`
        id, created_at AS createdAt, caller_id AS callerId, actor, operation,
        summary, undo_state AS undoState, undoes_id AS undoesId,
        undone_by_id AS undoneById
      `);
      const findRow = SqlSchema.findOneOption({
        Request: Schema.Int,
        Result: ActivityRow,
        execute: (id) =>
          sql`SELECT ${columns} FROM mai_server_activity WHERE id = ${id}`,
      });
      const find = (id: number) =>
        findRow(id).pipe(
          Effect.map(Option.map(_entry)),
          Effect.catchTag("SchemaError", Effect.die)
        );

      const record = Effect.fn("Activities.record")(
        function* (write: CommittedWrite) {
          const changes = write.captured
            ? yield* capture.changesOf(write.revision)
            : [];
          const undoneId =
            write.operation === UndoOperation
              ? Option.getOrNull(
                  Schema.decodeUnknownOption(
                    Schema.Struct({ activityId: ActivityId })
                  )(write.payload).pipe(Option.map((input) => input.activityId))
                )
              : null;
          const inner =
            undoneId === null
              ? Option.none()
              : Option.map(yield* find(undoneId), (entry) => ({
                  activityId: entry.id,
                  operation: entry.operation,
                  summary: entry.summary,
                }));
          const summary = yield* summarize({ write, changes, inner }).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.provideService(NutritionStore, nutrition),
            Effect.provideService(EventTrackingStore, events)
          );
          const now = yield* Clock.currentTimeMillis;
          yield* sql`
          INSERT INTO mai_server_activity ${sql.insert({
            id: write.revision,
            created_at: now,
            caller_id: write.caller.id,
            actor: yield* encodeActor(actorOf(write)),
            operation: write.operation,
            summary: yield* encodeSummary(summary),
            undo_state: write.captured ? "available" : "import",
            undoes_id: undoneId,
            undone_by_id: null,
          })}
        `;
          const cutoff = now - UndoRetentionMillis;
          const firstKept = yield* firstNumberOrNull(
            sql`SELECT MIN(id) AS value FROM mai_server_activity WHERE created_at >= ${cutoff}`
          );
          const keepFrom = firstKept ?? write.revision;
          yield* capture.forget({ before: keepFrom });
          yield* sql`
          UPDATE mai_server_activity SET undo_state = 'expired'
          WHERE id < ${keepFrom} AND undo_state = 'available'
        `;
        },
        Effect.catchTag("SchemaError", Effect.die)
      );

      return Activities.of({
        find,
        hook: {
          name: "activity-log",
          inTransaction: record,
          afterCommit: () => Effect.void,
        },
      });
    })
  );
}

const _serverFailure = (error: SqlError) =>
  Effect.logError("An activity operation failed", error).pipe(
    Effect.andThen(
      Effect.fail(
        new ServerFailure({
          message: "The server could not read the activity.",
        })
      )
    )
  );

export const ActivityLogLayer = Layer.effect(
  ActivityLog,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const capture = yield* RowCapture;
    const activities = yield* Activities;

    const columns = sql.literal(`
      id, created_at AS createdAt, caller_id AS callerId, actor, operation,
      summary, undo_state AS undoState, undoes_id AS undoesId,
      undone_by_id AS undoneById
    `);
    const listRows = SqlSchema.findAll({
      Request: Schema.Struct({
        before: Schema.NullOr(Schema.Int),
        limit: Schema.Int,
      }),
      Result: ActivityRow,
      execute: ({ before, limit }) => sql`
        SELECT ${columns} FROM mai_server_activity
        WHERE ${before === null ? sql`1 = 1` : sql`id < ${before}`}
        ORDER BY id DESC LIMIT ${limit}
      `,
    });
    const findRow = SqlSchema.findOneOption({
      Request: Schema.Int,
      Result: ActivityRow,
      execute: (id) =>
        sql`SELECT ${columns} FROM mai_server_activity WHERE id = ${id}`,
    });
    const foreignKeyViolations = sql`PRAGMA foreign_key_check`.pipe(
      Effect.flatMap(
        Schema.decodeUnknownEffect(Schema.Array(ForeignKeyViolation))
      ),
      Effect.map((rows) =>
        rows.map(
          (row) =>
            `${row.table}\u0000${row.rowid ?? ""}\u0000${row.parent}\u0000${row.fkid}`
        )
      ),
      Effect.catchTag("SchemaError", Effect.die)
    );

    const entriesOutsideTheirDayPlan = sql`
      SELECT meal_entries.id AS id
      FROM meal_entries
      JOIN daily_logs ON daily_logs.date_key = meal_entries.date_key
      WHERE NOT EXISTS (
        SELECT 1 FROM plan_meals
        WHERE plan_meals.id = meal_entries.meal_id
          AND plan_meals.plan_id = daily_logs.plan_id
      )
    `.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(EntryIdRow))),
      Effect.map((rows) => rows.map((row) => row.id)),
      Effect.catchTag("SchemaError", Effect.die)
    );

    const notFound = (activityId: ActivityId) =>
      new ActivityNotFound({ activityId });

    const undo = Effect.fn("ActivityLog.undo")(function* (
      activityId: ActivityId
    ) {
      const pending = yield* PendingActivity;
      if (Option.isNone(pending)) {
        return yield* Effect.die("An undo runs only through the write seam.");
      }
      const caller = yield* ActiveCaller;
      const target = yield* findRow(activityId).pipe(
        Effect.catchTag("SchemaError", Effect.die)
      );
      if (Option.isNone(target)) {
        return yield* notFound(activityId);
      }
      const row = target.value;
      if (
        Option.isSome(caller) &&
        caller.value.scope === "agent" &&
        row.callerId !== caller.value.id
      ) {
        return yield* _refused({
          activityId,
          reason: "not-own-write",
          message: "An agent token may undo only its own writes.",
        });
      }
      if (row.undoneById !== null) {
        return yield* _refused({
          activityId,
          reason: "already-undone",
          message: `This write was already undone by activity ${row.undoneById}. Undo that to redo it.`,
        });
      }
      const touched = touchedRows(yield* capture.changesOf(activityId));
      if (
        row.undoState !== "available" ||
        !Array.isReadonlyArrayNonEmpty(touched)
      ) {
        return yield* _refused({
          activityId,
          reason: "not-undoable",
          message:
            row.undoState === "import"
              ? "An import replaced all data and cannot be undone."
              : "The server no longer keeps what this write replaced.",
        });
      }

      const conflictChecks = yield* Effect.forEach(touched, (touchedRow) =>
        Effect.gen(function* () {
          const current = Option.getOrNull(
            yield* capture.currentRow({
              table: touchedRow.table,
              key: touchedRow.key,
            })
          );
          if (current === touchedRow.after) {
            return Option.none();
          }
          const later = yield* capture.laterChange({
            table: touchedRow.table,
            key: touchedRow.key,
            seq: touchedRow.lastSeq,
          });
          return Option.some({
            table: touchedRow.table,
            key: touchedRow.key,
            changedBy: Option.getOrNull(
              Option.map(later, (change) => ActivityId.make(change.activityId))
            ),
          });
        })
      );
      const conflicts = Array.getSomes(conflictChecks);
      if (Array.isReadonlyArrayNonEmpty(conflicts)) {
        return yield* _refused({
          activityId,
          reason: "changed-since",
          message:
            "Later writes changed the same data, so undoing this would overwrite them. Undo those first.",
          conflicts,
        });
      }

      const brokenBefore = yield* foreignKeyViolations;
      const hiddenBefore = yield* entriesOutsideTheirDayPlan;
      const byFirstSeq = touched.toSorted(
        (left, right) => left.firstSeq - right.firstSeq
      );
      const removals = byFirstSeq
        .filter((touchedRow) => touchedRow.before === null)
        .toReversed();
      const updates = byFirstSeq.filter(
        (touchedRow) => touchedRow.before !== null && touchedRow.after !== null
      );
      const restores = byFirstSeq.filter(
        (touchedRow) => touchedRow.before !== null && touchedRow.after === null
      );
      yield* Effect.forEach(
        [...removals, ...updates, ...restores],
        (touchedRow) =>
          capture.restoreRow({
            table: touchedRow.table,
            key: touchedRow.key,
            row: touchedRow.before,
          }),
        { discard: true }
      ).pipe(
        Effect.catchIf(
          (error) =>
            error instanceof SqlError &&
            /constraint/i.test(String(error.cause ?? error.message)),
          () =>
            Effect.fail(
              _refused({
                activityId,
                reason: "would-collide",
                message:
                  "Restoring this data would collide with data written later.",
              })
            )
        )
      );
      const brokenAfter = yield* foreignKeyViolations;
      const broken = [...brokenAfter].filter(
        (violation) => !brokenBefore.includes(violation)
      );
      if (Array.isReadonlyArrayNonEmpty(broken)) {
        return yield* _refused({
          activityId,
          reason: "would-break-references",
          message:
            "Later data refers to what this undo would remove. Remove that first.",
        });
      }
      const hidden = (yield* entriesOutsideTheirDayPlan).filter(
        (entryId) => !hiddenBefore.includes(entryId)
      );
      if (Array.isReadonlyArrayNonEmpty(hidden)) {
        return yield* _refused({
          activityId,
          reason: "would-break-references",
          message: `Entries logged later belong to meals of the plan this undo would take off their day, so they would no longer show (${hidden.length} ${hidden.length === 1 ? "entry" : "entries"}). Move or delete those first.`,
        });
      }
      yield* sql`
        UPDATE mai_server_activity SET undone_by_id = ${pending.value}
        WHERE id = ${activityId}
      `;
      if (row.undoesId !== null) {
        yield* sql`
          UPDATE mai_server_activity SET undone_by_id = NULL
          WHERE id = ${row.undoesId}
        `;
      }
      const undone = yield* activities.find(activityId);
      if (Option.isNone(undone)) {
        return yield* notFound(activityId);
      }
      return new UndidActivity({
        undone: undone.value,
        undoActivityId: ActivityId.make(pending.value),
      });
    });

    return ActivityLog.of({
      list: ({ input }) =>
        Effect.gen(function* () {
          const limit = input.limit ?? DefaultPageSize;
          const rows = yield* listRows({
            before: input.before ?? null,
            limit: limit + 1,
          });
          const page = rows.slice(0, limit);
          return new ActivityPage({
            entries: page.map(_entry),
            nextBefore:
              rows.length > limit
                ? Option.getOrNull(
                    Option.map(Array.last(page), (last) => last.id)
                  )
                : null,
          });
        }).pipe(
          Effect.catchTag("SchemaError", Effect.die),
          Effect.catchTag("SqlError", _serverFailure)
        ),
      get: ({ input }) =>
        activities.find(input.activityId).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.fail(notFound(input.activityId)),
              onSome: Effect.succeed,
            })
          ),
          Effect.catchTag("SqlError", _serverFailure)
        ),
      undo: ({ input }) =>
        undo(input.activityId).pipe(
          Effect.catchTag("SqlError", _serverFailure)
        ),
    });
  })
);
