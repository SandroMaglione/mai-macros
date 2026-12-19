import type {
  ActivityId,
  ActivitySummary,
  PlainActivitySummary,
  RecordedEventItem,
} from "@mai/api/activity";
import { RunReminderActionInput } from "@mai/api/reminders";
import type {
  RecordableEvent,
  RecordableEventId,
  RecordedEvent,
} from "@mai/event-tracking/domain";
import { formatEntryValue } from "@mai/event-tracking/trackers";
import {
  ArchivedRecordableEvent,
  CreatedRecordableEvent,
  UnarchivedRecordableEvent,
  UpdatedRecordableEvent,
} from "@mai/event-tracking/services/recordable-events";
import {
  DeletedRecordedEvent,
  RecordedEventNow,
  RecordedEventOnPastDay,
  RecordedEventsOnPastDay,
  UpdatedRecordedEvent,
} from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import { shiftDateKey } from "@mai/nutrition/date-key-arithmetic";
import {
  FoodId,
  MealEntryId,
  isCatalogMealEntry,
  mealEntryFoodIds,
} from "@mai/nutrition/domain";
import type { DateKey, Food, MealEntry, MealId } from "@mai/nutrition/domain";
import { resolveMealEntryNutrients } from "@mai/nutrition/reporting";
import {
  DeletedBodyWeightEntry,
  ImportedBodyWeightEntries,
  SavedBodyWeightEntry,
} from "@mai/nutrition/services/body-weights";
import {
  ChangedDayMode,
  ChangedDayPlan,
  ChangedWaterServings,
  OpenedDay,
  RemovedDay,
} from "@mai/nutrition/services/daily-logs";
import {
  AddedFoodPortion,
  AddedFoodPrice,
  CopiedFood,
  CreatedFood,
  EditedFood,
  EditedFoodPortion,
  EditedFoodPrice,
  RemovedFoodPortion,
  RemovedFoodPrice,
  SelectedCurrentFoodPrice,
} from "@mai/nutrition/services/foods";
import type { FoodChange } from "@mai/api/activity";
import {
  CopiedMealEntries,
  CreatedMealEntry,
  DeletedMealEntry,
  RevisedMealEntry,
} from "@mai/nutrition/services/meal-entries";
import {
  CreatedMealPlan,
  RevisedMealPlan,
  SetActiveMealPlan,
} from "@mai/nutrition/services/meal-plans";
import { NutritionStore } from "@mai/nutrition/services/store";
import { Array, Effect, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { RowChange } from "../services/row-capture.ts";
import type { CommittedWrite } from "../services/writes.ts";

const MealNameRow = Schema.Struct({ name: Schema.String });

export const changedRows = ({
  operation,
  changes,
}: {
  readonly operation: string;
  readonly changes: readonly RowChange[];
}): PlainActivitySummary => {
  const tables = Array.dedupe(changes.map((change) => change.table));
  return {
    _tag: "Changed",
    operation,
    rows: tables.map((table) => {
      const ofTable = changes.filter((change) => change.table === table);
      return {
        table,
        inserted: ofTable.filter((change) => change.before === null).length,
        updated: ofTable.filter(
          (change) => change.before !== null && change.after !== null
        ).length,
        deleted: ofTable.filter((change) => change.after === null).length,
      };
    }),
  };
};

export const entryEnergyKcal = ({
  entry,
  foods,
}: {
  readonly entry: MealEntry;
  readonly foods: readonly Food[];
}) => {
  const food = isCatalogMealEntry(entry)
    ? foods.find((candidate) => candidate.id === entry.foodId)
    : undefined;
  return resolveMealEntryNutrients({ food, mealEntry: entry }).energyKcal;
};

const _description = ({
  entry,
  foods,
}: {
  readonly entry: MealEntry;
  readonly foods: readonly Food[];
}) =>
  isCatalogMealEntry(entry)
    ? (foods.find((candidate) => candidate.id === entry.foodId)?.name ??
      "Unknown food")
    : entry.name;

export const sumEnergyKcal = (
  values: readonly ReturnType<typeof entryEnergyKcal>[]
): number | null => {
  const known = values.flatMap((value) =>
    value._tag === "Unknown" ? [] : [value.value]
  );
  return !Array.isReadonlyArrayNonEmpty(known)
    ? null
    : known.reduce((total, value) => total + value, 0);
};

const _FoodChangeByOperation: Readonly<Record<string, FoodChange>> = {
  "Foods.setFoodMassVolumeConversion": "conversion",
};

const _foodSummary = ({
  food,
  change,
  revisedMealEntryCount,
}: {
  readonly food: Food;
  readonly change: FoodChange;
  readonly revisedMealEntryCount: number;
}): PlainActivitySummary => ({
  _tag: "FoodChanged",
  foodId: food.id,
  name: food.name,
  brand: food.brand ?? null,
  change,
  revisedMealEntryCount,
});

const _eventItem = (event: {
  readonly name: string;
  readonly emoji: (typeof RecordedEventItem.Type)["emoji"];
}): typeof RecordedEventItem.Type => ({
  name: event.name,
  emoji: event.emoji,
});

const _entryItem = ({
  entry,
  tracker,
}: {
  readonly entry: RecordedEvent;
  readonly tracker: RecordableEvent;
}): typeof RecordedEventItem.Type => {
  const note =
    entry.note === undefined
      ? ""
      : entry.note.length > 60
        ? `${entry.note.slice(0, 59)}…`
        : entry.note;
  const detail = [formatEntryValue({ entry, tracker }), note]
    .filter((part) => part !== "")
    .join(" · ");

  return detail === ""
    ? _eventItem(tracker)
    : { ..._eventItem(tracker), detail };
};

export const summarize = Effect.fn("summarize")(function* ({
  write,
  changes,
  inner,
}: {
  readonly write: CommittedWrite;
  readonly changes: readonly RowChange[];
  readonly inner: Option.Option<{
    readonly activityId: ActivityId;
    readonly operation: string;
    readonly summary: ActivitySummary;
  }>;
}) {
  const sql = yield* SqlClient.SqlClient;
  const nutrition = yield* NutritionStore;
  const events = yield* EventTrackingStore;
  const fallback = changedRows({ operation: write.operation, changes });

  const mealName = (mealId: MealId) =>
    SqlSchema.findOneOption({
      Request: Schema.String,
      Result: MealNameRow,
      execute: (id) => sql`SELECT name FROM plan_meals WHERE id = ${id}`,
    })(mealId).pipe(
      Effect.map((row) =>
        Option.getOrNull(Option.map(row, (found) => found.name))
      )
    );

  const foodsOf = (entries: readonly MealEntry[]) =>
    nutrition.findFoodsByIds(Array.dedupe(mealEntryFoodIds(entries)));

  const mealLogged = ({
    entries,
    repeatedFromDateKey,
  }: {
    readonly entries: readonly MealEntry[];
    readonly repeatedFromDateKey: DateKey | null;
  }) =>
    Effect.gen(function* () {
      const first = Array.head(entries);
      if (Option.isNone(first)) {
        return fallback;
      }
      const foods = yield* foodsOf(entries);
      const energies = entries.map((entry) =>
        entryEnergyKcal({ entry, foods })
      );
      return {
        _tag: "MealLogged",
        dateKey: first.value.dateKey,
        mealId: first.value.mealId,
        mealName: yield* mealName(first.value.mealId),
        itemCount: entries.length,
        energyKcal: sumEnergyKcal(energies),
        estimatedCount: energies.filter((value) => value._tag === "Estimated")
          .length,
        unknownEnergyCount: energies.filter((value) => value._tag === "Unknown")
          .length,
        repeatedFromDateKey,
      } satisfies PlainActivitySummary;
    });

  const sourceDateKey = (ids: readonly MealEntryId[]) =>
    Effect.gen(function* () {
      const first = Array.head(ids);
      if (Option.isNone(first)) {
        return null;
      }
      const found = yield* nutrition.findMealEntryById(first.value);
      return Option.getOrNull(
        Option.map(Array.head(found), (entry) => entry.dateKey)
      );
    });

  const insertedMealEntries = Effect.gen(function* () {
    const ids = changes
      .filter(
        (change) => change.table === "meal_entries" && change.before === null
      )
      .flatMap((change) =>
        Option.toArray(
          Schema.decodeOption(
            Schema.fromJsonString(Schema.Tuple([MealEntryId]))
          )(change.key)
        )
      )
      .map(([id]) => id);
    const found = yield* Effect.forEach(ids, (id) =>
      nutrition.findMealEntryById(id)
    );
    return found.flat();
  });

  const recordableEvent = (id: RecordableEventId) =>
    events
      .findRecordableEventById(id)
      .pipe(Effect.map((found) => Array.head(found)));

  const result = write.result;

  const describe: Effect.Effect<PlainActivitySummary, unknown> = Effect.gen(
    function* () {
      if (result instanceof CreatedMealEntry) {
        return yield* mealLogged({
          entries: [result.mealEntry],
          repeatedFromDateKey: null,
        });
      }
      if (result instanceof CopiedMealEntries) {
        const ids = Option.match(
          Schema.decodeUnknownOption(
            Schema.Struct({ mealEntryIds: Schema.Array(MealEntryId) })
          )(write.payload),
          { onNone: () => [], onSome: (payload) => payload.mealEntryIds }
        );
        return yield* mealLogged({
          entries: result.mealEntries,
          repeatedFromDateKey: yield* sourceDateKey(ids),
        });
      }
      if (result instanceof RevisedMealEntry) {
        const entries = [result.mealEntry, result.previousMealEntry];
        const foods = yield* foodsOf(entries);
        return {
          _tag: "MealEntryEdited",
          dateKey: result.mealEntry.dateKey,
          mealId: result.mealEntry.mealId,
          mealName: yield* mealName(result.mealEntry.mealId),
          description: _description({ entry: result.mealEntry, foods }),
          energyKcal: sumEnergyKcal([
            entryEnergyKcal({ entry: result.mealEntry, foods }),
          ]),
          previousEnergyKcal: sumEnergyKcal([
            entryEnergyKcal({ entry: result.previousMealEntry, foods }),
          ]),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof DeletedMealEntry) {
        const foods = yield* foodsOf([result.mealEntry]);
        return {
          _tag: "MealEntryDeleted",
          dateKey: result.mealEntry.dateKey,
          mealId: result.mealEntry.mealId,
          mealName: yield* mealName(result.mealEntry.mealId),
          description: _description({ entry: result.mealEntry, foods }),
          energyKcal: sumEnergyKcal([
            entryEnergyKcal({ entry: result.mealEntry, foods }),
          ]),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof SavedBodyWeightEntry) {
        return {
          _tag: "WeightSaved",
          dateKey: result.bodyWeightEntry.dateKey,
          weightKilograms: result.bodyWeightEntry.weightKilograms,
          previousWeightKilograms:
            result.previousBodyWeightEntry?.weightKilograms ?? null,
        } satisfies PlainActivitySummary;
      }
      if (result instanceof DeletedBodyWeightEntry) {
        return {
          _tag: "WeightDeleted",
          dateKey: result.bodyWeightEntry.dateKey,
          weightKilograms: result.bodyWeightEntry.weightKilograms,
        } satisfies PlainActivitySummary;
      }
      if (result instanceof ImportedBodyWeightEntries) {
        return {
          _tag: "WeightsImported",
          count: result.savedBodyWeightEntries.length,
        } satisfies PlainActivitySummary;
      }
      if (result instanceof ChangedWaterServings) {
        const before = changes.find(
          (change) => change.table === "daily_logs" && change.before !== null
        );
        const previous = Option.flatMap(
          Option.fromNullishOr(before?.before),
          Schema.decodeUnknownOption(
            Schema.fromJsonString(
              Schema.Struct({ water_servings: Schema.NullOr(Schema.Int) })
            )
          )
        );
        return {
          _tag: "WaterSet",
          dateKey: result.dailyLog.dateKey,
          servings: result.dailyLog.waterServings,
          previousServings: Option.getOrNull(
            Option.map(previous, (row) => row.water_servings)
          ),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof ChangedDayMode) {
        const before = changes.find(
          (change) => change.table === "daily_logs" && change.before !== null
        );
        const previous = Option.flatMap(
          Option.fromNullishOr(before?.before),
          Schema.decodeUnknownOption(
            Schema.fromJsonString(
              Schema.Struct({
                mode: Schema.Literals(["eating", "fasting", "not-recorded"]),
              })
            )
          )
        );
        return {
          _tag: "DayModeSet",
          dateKey: result.dailyLog.dateKey,
          mode: result.dailyLog.mode,
          previousMode: Option.getOrNull(
            Option.map(previous, (row) => row.mode)
          ),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof ChangedDayPlan) {
        return {
          _tag: "DayChanged",
          dateKey: result.dailyLog.dateKey,
          change: "plan-changed",
        } satisfies PlainActivitySummary;
      }
      if (result instanceof OpenedDay) {
        return {
          _tag: "DayChanged",
          dateKey: result.dailyLog.dateKey,
          change: "opened",
        } satisfies PlainActivitySummary;
      }
      if (result instanceof RemovedDay) {
        return {
          _tag: "DayChanged",
          dateKey: result.dailyLog.dateKey,
          change: "removed",
        } satisfies PlainActivitySummary;
      }
      if (
        result instanceof RecordedEventNow ||
        result instanceof RecordedEventOnPastDay
      ) {
        return {
          _tag: "EventsRecorded",
          dateKey: result.recordedEvent.dateKey,
          events: [
            _entryItem({
              entry: result.recordedEvent,
              tracker: result.recordableEvent,
            }),
          ],
        } satisfies PlainActivitySummary;
      }
      if (result instanceof UpdatedRecordedEvent) {
        return {
          _tag: "EventEdited",
          dateKey: result.recordedEvent.dateKey,
          event: _entryItem({
            entry: result.recordedEvent,
            tracker: result.recordableEvent,
          }),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof RecordedEventsOnPastDay) {
        const first = Array.head(result.recordedEvents);
        if (Option.isNone(first)) {
          return fallback;
        }
        const items = yield* Effect.forEach(result.recordedEvents, (event) =>
          recordableEvent(event.recordableEventId)
        );
        return {
          _tag: "EventsRecorded",
          dateKey: first.value.dateKey,
          events: items.flatMap((item) =>
            Option.toArray(Option.map(item, _eventItem))
          ),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof DeletedRecordedEvent) {
        const event = yield* recordableEvent(
          result.recordedEvent.recordableEventId
        );
        if (Option.isNone(event)) {
          return fallback;
        }
        return {
          _tag: "EventDeleted",
          dateKey: result.recordedEvent.dateKey,
          event: _entryItem({
            entry: result.recordedEvent,
            tracker: event.value,
          }),
        } satisfies PlainActivitySummary;
      }
      if (result instanceof CreatedRecordableEvent) {
        return {
          _tag: "EventTypeChanged",
          event: _eventItem(result.recordableEvent),
          change: "created",
        } satisfies PlainActivitySummary;
      }
      if (
        result instanceof UpdatedRecordableEvent ||
        result instanceof ArchivedRecordableEvent ||
        result instanceof UnarchivedRecordableEvent
      ) {
        return {
          _tag: "EventTypeChanged",
          event: _eventItem(result.recordableEvent),
          change:
            result instanceof UpdatedRecordableEvent
              ? "updated"
              : result instanceof ArchivedRecordableEvent
                ? "archived"
                : "unarchived",
        } satisfies PlainActivitySummary;
      }
      if (result instanceof CreatedFood || result instanceof CopiedFood) {
        return {
          _tag: "FoodCreated",
          foodId: result.food.id,
          name: result.food.name,
          brand: result.food.brand ?? null,
          copiedFromFoodId:
            result instanceof CopiedFood ? result.sourceFood.id : null,
        } satisfies PlainActivitySummary;
      }
      if (result instanceof EditedFood) {
        return _foodSummary({
          food: result.food,
          change: _FoodChangeByOperation[write.operation] ?? "details",
          revisedMealEntryCount: result.revisedMealEntryCount,
        });
      }
      if (result instanceof AddedFoodPortion) {
        return _foodSummary({
          food: result.food,
          change: "portion-added",
          revisedMealEntryCount: 0,
        });
      }
      if (result instanceof EditedFoodPortion) {
        return _foodSummary({
          food: result.food,
          change: "portion-changed-everywhere",
          revisedMealEntryCount: result.revisedMealEntryCount,
        });
      }
      if (result instanceof RemovedFoodPortion) {
        return _foodSummary({
          food: result.food,
          change: "portion-removed",
          revisedMealEntryCount: 0,
        });
      }
      if (result instanceof AddedFoodPrice) {
        return _foodSummary({
          food: result.food,
          change: "price-added",
          revisedMealEntryCount: 0,
        });
      }
      if (result instanceof EditedFoodPrice) {
        return _foodSummary({
          food: result.food,
          change: "price-edited",
          revisedMealEntryCount: 0,
        });
      }
      if (result instanceof RemovedFoodPrice) {
        return _foodSummary({
          food: result.food,
          change: "price-removed",
          revisedMealEntryCount: 0,
        });
      }
      if (result instanceof SelectedCurrentFoodPrice) {
        return _foodSummary({
          food: result.food,
          change: "price-selected",
          revisedMealEntryCount: 0,
        });
      }
      if (write.operation === "Foods.deleteUnused") {
        const deleted = changes.find(
          (change) => change.table === "foods" && change.after === null
        );
        const food = Option.flatMap(
          Option.fromNullishOr(deleted?.before),
          Schema.decodeUnknownOption(
            Schema.fromJsonString(
              Schema.Struct({
                id: FoodId,
                name: Schema.String,
                brand: Schema.NullOr(Schema.String),
              })
            )
          )
        );
        if (Option.isSome(food)) {
          return {
            _tag: "FoodDeleted",
            foodId: food.value.id,
            name: food.value.name,
            brand: food.value.brand,
          } satisfies PlainActivitySummary;
        }
        return fallback;
      }
      if (
        result instanceof CreatedMealPlan ||
        result instanceof RevisedMealPlan ||
        result instanceof SetActiveMealPlan
      ) {
        return {
          _tag: "PlanChanged",
          name: result.plan.name,
          change:
            result instanceof CreatedMealPlan
              ? "created"
              : result instanceof RevisedMealPlan
                ? "revised"
                : "activated",
        } satisfies PlainActivitySummary;
      }
      if (
        write.operation === "Sync.import" ||
        write.operation === "Backups.importFromJson"
      ) {
        return { _tag: "DataImported" } satisfies PlainActivitySummary;
      }
      const reminderAction = Schema.decodeUnknownOption(RunReminderActionInput)(
        write.payload
      );
      if (
        write.operation === "Reminders.runAction" &&
        Option.isSome(reminderAction)
      ) {
        const input = reminderAction.value;
        if (input.action._tag === "SameAsYesterday") {
          return yield* mealLogged({
            entries: yield* insertedMealEntries,
            repeatedFromDateKey: yield* shiftDateKey({
              dateKey: input.action.dateKey,
              days: -1,
            }),
          });
        }
        const day = changes.find((change) => change.table === "daily_logs");
        const previous = Option.flatMap(
          Option.fromNullishOr(day?.before),
          Schema.decodeUnknownOption(
            Schema.fromJsonString(
              Schema.Struct({
                mode: Schema.Literals(["eating", "fasting", "not-recorded"]),
              })
            )
          )
        );
        return {
          _tag: "DayModeSet",
          dateKey: input.action.dateKey,
          mode: "fasting",
          previousMode: Option.getOrNull(
            Option.map(previous, (row) => row.mode)
          ),
        } satisfies PlainActivitySummary;
      }
      return fallback;
    }
  );

  if (Option.isSome(inner)) {
    const undone = inner.value.summary;
    return {
      _tag: "Undone",
      undoneActivityId: inner.value.activityId,
      undoneOperation: inner.value.operation,
      undoneSummary:
        undone._tag === "Undone"
          ? {
              _tag: "Undone",
              undoneActivityId: undone.undoneActivityId,
              undoneOperation: undone.undoneOperation,
            }
          : undone,
    } satisfies ActivitySummary;
  }

  return yield* describe.pipe(
    Effect.catch((error) =>
      Effect.logWarning(
        "An activity summary fell back to row counts",
        error
      ).pipe(Effect.as(fallback))
    )
  );
});
