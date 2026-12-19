import type { Caller } from "@mai/api/caller";
import { Array, Effect, Match, MutableHashMap, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { RowCapture } from "./row-capture.ts";
import type { RowChange } from "./row-capture.ts";

const RowObject = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);
const decodeRow = Schema.decodeUnknownOption(RowObject);

const CallerRow = Schema.Struct({ callerId: Schema.String });

const WaterIgnoredColumns: readonly string[] = ["water_servings", "updated_at"];

export const raisesWater = (change: RowChange) => {
  if (change.table !== "daily_logs" || change.after === null) {
    return false;
  }
  const before = decodeRow(change.before);
  const after = decodeRow(change.after);
  if (Option.isNone(before) || Option.isNone(after)) {
    return false;
  }
  const otherColumnsUnchanged = Object.keys(after.value).every(
    (column) =>
      WaterIgnoredColumns.includes(column) ||
      before.value[column] === after.value[column]
  );
  const previous = before.value["water_servings"];
  const next = after.value["water_servings"];
  return (
    otherColumnsUnchanged &&
    typeof next === "number" &&
    (previous === null || (typeof previous === "number" && next > previous))
  );
};

const _changesOnly = (options: {
  readonly change: RowChange;
  readonly columns: readonly string[];
}) => {
  if (options.change.after === null) {
    return false;
  }
  const before = decodeRow(options.change.before);
  const after = decodeRow(options.change.after);
  if (Option.isNone(before) || Option.isNone(after)) {
    return false;
  }
  const columns = Array.union(
    Object.keys(before.value),
    Object.keys(after.value)
  );
  return columns.every(
    (column) =>
      options.columns.includes(column) ||
      before.value[column] === after.value[column]
  );
};

const PlanSelectionColumns: readonly string[] = ["plan_id", "updated_at"];

const PeriodEndColumns: readonly string[] = [
  "ongoing",
  "end_date_key",
  "updated_at",
];

export const endsPeriod = (change: RowChange) => {
  if (change.table !== "recorded_events" || change.after === null) {
    return false;
  }
  const before = decodeRow(change.before);
  const after = decodeRow(change.after);
  return (
    Option.isSome(before) &&
    Option.isSome(after) &&
    before.value["ongoing"] === 1 &&
    after.value["ongoing"] === 0 &&
    _changesOnly({ change, columns: PeriodEndColumns })
  );
};

export const planToolAllows = (options: {
  readonly operation: string;
  readonly change: RowChange;
}) => {
  const { change } = options;
  return Match.value(options.operation).pipe(
    Match.when(
      "Mcp.edit_plan",
      () =>
        change.table === "plans" ||
        change.table === "plan_meals" ||
        (change.table === "active_meal_plan_selections" &&
          _changesOnly({ change, columns: PlanSelectionColumns }))
    ),
    Match.when(
      "Mcp.set_day_plan",
      () =>
        ((change.table === "daily_logs" ||
          change.table === "active_meal_plan_selections") &&
          _changesOnly({ change, columns: PlanSelectionColumns })) ||
        (change.table === "meal_entries" &&
          _changesOnly({ change, columns: ["meal_id", "updated_at"] }))
    ),
    Match.orElse(() => false)
  );
};

export const agentWriteViolations = Effect.fn("agentWriteViolations")(
  function* ({
    caller,
    activityId,
    operation,
  }: {
    readonly caller: Caller;
    readonly activityId: number;
    readonly operation: string;
  }) {
    const sql = yield* SqlClient.SqlClient;
    const capture = yield* RowCapture;
    const findCaller = SqlSchema.findOneOption({
      Request: Schema.Int,
      Result: CallerRow,
      execute: (id) =>
        sql`SELECT caller_id AS callerId FROM mai_server_activity WHERE id = ${id}`,
    });
    const writers = MutableHashMap.empty<number, boolean>();
    const byCaller = (writerActivityId: number) =>
      Effect.gen(function* () {
        if (writerActivityId === activityId) {
          return true;
        }
        const known = MutableHashMap.get(writers, writerActivityId);
        if (Option.isSome(known)) {
          return known.value;
        }
        const writer = yield* findCaller(writerActivityId).pipe(
          Effect.catchTag("SchemaError", Effect.die)
        );
        const own =
          Option.isSome(writer) && writer.value.callerId === caller.id;
        MutableHashMap.set(writers, writerActivityId, own);
        return own;
      });
    const isOwn = (change: RowChange) =>
      Effect.gen(function* () {
        const life = yield* capture.lifeBefore({
          table: change.table,
          key: change.key,
          seq: change.seq,
        });
        const last = life.at(-1);
        if (last === undefined || last.after !== change.before) {
          return false;
        }
        for (const earlier of life) {
          if (!(yield* byCaller(earlier.activityId))) {
            return false;
          }
        }
        return true;
      });
    const changes = yield* capture.changesOf(activityId);
    const violations = yield* Effect.filter(
      changes.filter((change) => change.before !== null),
      (change) =>
        raisesWater(change) ||
        endsPeriod(change) ||
        planToolAllows({ operation, change })
          ? Effect.succeed(false)
          : Effect.map(isOwn(change), (own) => !own)
    );
    return violations.map((change) => ({
      table: change.table,
      key: change.key,
    }));
  }
);
