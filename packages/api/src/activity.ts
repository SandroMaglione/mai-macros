import { EventEmoji } from "@mai/event-tracking/domain";
import { DailyLogMode, DateKey, FoodId, MealId } from "@mai/nutrition/domain";
import { ReminderKind } from "@mai/nutrition/reminders";
import { Schema } from "effect";

import { CredentialId } from "./caller.ts";
import { ApiScope } from "./scopes.ts";

export const ActivityId = Schema.Int.check(Schema.isGreaterThan(0))
  .pipe(Schema.brand("ActivityId"))
  .annotate({
    description:
      "One committed write to the owner's data. It is the revision the write produced, so a larger id is a later write.",
  });
export type ActivityId = typeof ActivityId.Type;

export const ReminderActionTaken = Schema.Literals([
  "SameAsYesterday",
  "MarkAsFasting",
]).annotate({
  description:
    "The quick action the owner tapped on a reminder notification. Later and EnterWeight write nothing.",
});
export type ReminderActionTaken = typeof ReminderActionTaken.Type;

export const ActivityActor = Schema.Union([
  Schema.TaggedStruct("Session", {
    credentialId: CredentialId,
    name: Schema.String.annotate({ description: "The signed-in device." }),
  }).annotate({ description: "The owner, from a signed-in app session." }),
  Schema.TaggedStruct("Token", {
    credentialId: CredentialId,
    name: Schema.String.annotate({
      description: "The token's name, such as Claude.",
    }),
    scope: ApiScope,
  }).annotate({ description: "A named API token, such as an AI agent." }),
  Schema.TaggedStruct("ReminderAction", {
    credentialId: CredentialId,
    name: Schema.String.annotate({
      description: "The session that ran the notification action.",
    }),
    reminderKind: ReminderKind,
    action: ReminderActionTaken,
  }).annotate({
    description: "The owner tapped a quick action on a reminder notification.",
  }),
]).annotate({ description: "Who made a write." });
export type ActivityActor = typeof ActivityActor.Type;

const NullableKcal = Schema.NullOr(Schema.Number).annotate({
  description:
    "Sum of the known energy values in kcal. Null when no value is known.",
});

const MealName = Schema.NullOr(Schema.String).annotate({
  description: "The plan meal's name, null when the meal no longer exists.",
});

export const MealLoggedSummary = Schema.TaggedStruct("MealLogged", {
  dateKey: DateKey,
  mealId: MealId,
  mealName: MealName,
  itemCount: Schema.Int,
  energyKcal: NullableKcal,
  estimatedCount: Schema.Int.annotate({
    description: "Entries whose amount or nutrition is estimated.",
  }),
  unknownEnergyCount: Schema.Int.annotate({
    description: "Entries with no known energy value.",
  }),
  repeatedFromDateKey: Schema.NullOr(DateKey).annotate({
    description: "The day the entries were copied from, for a repeated meal.",
  }),
}).annotate({ description: "Lunch · 5 items · 758 kcal, 2 estimated" });

export const MealEntryEditedSummary = Schema.TaggedStruct("MealEntryEdited", {
  dateKey: DateKey,
  mealId: MealId,
  mealName: MealName,
  description: Schema.String.annotate({
    description: "The food's name or the one-off entry's description.",
  }),
  energyKcal: NullableKcal,
  previousEnergyKcal: NullableKcal,
});

export const MealEntryDeletedSummary = Schema.TaggedStruct("MealEntryDeleted", {
  dateKey: DateKey,
  mealId: MealId,
  mealName: MealName,
  description: Schema.String,
  energyKcal: NullableKcal,
});

export const WeightSavedSummary = Schema.TaggedStruct("WeightSaved", {
  dateKey: DateKey,
  weightKilograms: Schema.Number,
  previousWeightKilograms: Schema.NullOr(Schema.Number),
}).annotate({ description: "Weight 74.1 kg" });

export const WeightDeletedSummary = Schema.TaggedStruct("WeightDeleted", {
  dateKey: DateKey,
  weightKilograms: Schema.Number,
});

export const WeightsImportedSummary = Schema.TaggedStruct("WeightsImported", {
  count: Schema.Int,
});

export const WaterSetSummary = Schema.TaggedStruct("WaterSet", {
  dateKey: DateKey,
  servings: Schema.NullOr(Schema.Int).annotate({
    description: "250 ml servings. Null clears the record.",
  }),
  previousServings: Schema.NullOr(Schema.Int),
});

export const DayModeSetSummary = Schema.TaggedStruct("DayModeSet", {
  dateKey: DateKey,
  mode: DailyLogMode,
  previousMode: Schema.NullOr(DailyLogMode),
});

export const DayChangedSummary = Schema.TaggedStruct("DayChanged", {
  dateKey: DateKey,
  change: Schema.Literals(["opened", "removed", "plan-changed"]),
});

export const RecordedEventItem = Schema.Struct({
  name: Schema.String,
  emoji: EventEmoji,
  detail: Schema.optional(Schema.String).annotate({
    description:
      "The entry's value and note in words, such as 2 cups or 4/5 · slept badly.",
  }),
});

export const EventsRecordedSummary = Schema.TaggedStruct("EventsRecorded", {
  dateKey: DateKey,
  events: Schema.Array(RecordedEventItem),
});

export const EventDeletedSummary = Schema.TaggedStruct("EventDeleted", {
  dateKey: DateKey,
  event: RecordedEventItem,
});

export const EventEditedSummary = Schema.TaggedStruct("EventEdited", {
  dateKey: DateKey,
  event: RecordedEventItem,
});

export const EventTypeChangedSummary = Schema.TaggedStruct("EventTypeChanged", {
  event: RecordedEventItem,
  change: Schema.Literals(["created", "updated", "archived", "unarchived"]),
});

export const FoodCreatedSummary = Schema.TaggedStruct("FoodCreated", {
  foodId: FoodId,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  copiedFromFoodId: Schema.NullOr(FoodId),
}).annotate({ description: "New food: Yogurt greco 0%" });

export const FoodChange = Schema.Literals([
  "details",
  "conversion",
  "portion-added",
  "portion-changed-everywhere",
  "portion-removed",
  "price-added",
  "price-edited",
  "price-removed",
  "price-selected",
]);
export type FoodChange = typeof FoodChange.Type;

export const FoodChangedSummary = Schema.TaggedStruct("FoodChanged", {
  foodId: FoodId,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  change: FoodChange,
  revisedMealEntryCount: Schema.Int.annotate({
    description: "Past entries whose nutrition this change reinterpreted.",
  }),
});

export const FoodDeletedSummary = Schema.TaggedStruct("FoodDeleted", {
  foodId: FoodId,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
});

export const PlanChangedSummary = Schema.TaggedStruct("PlanChanged", {
  name: Schema.String,
  change: Schema.Literals(["created", "revised", "activated"]),
});

export const DataImportedSummary = Schema.TaggedStruct(
  "DataImported",
  {}
).annotate({ description: "A backup replaced all of the owner's data." });

export const RowChangeCount = Schema.Struct({
  table: Schema.String,
  inserted: Schema.Int,
  updated: Schema.Int,
  deleted: Schema.Int,
});

export const ChangedSummary = Schema.TaggedStruct("Changed", {
  operation: Schema.String,
  rows: Schema.Array(RowChangeCount),
}).annotate({
  description: "Any other write, described by the rows it changed.",
});

const PlainSummaries = [
  MealLoggedSummary,
  MealEntryEditedSummary,
  MealEntryDeletedSummary,
  WeightSavedSummary,
  WeightDeletedSummary,
  WeightsImportedSummary,
  WaterSetSummary,
  DayModeSetSummary,
  DayChangedSummary,
  EventsRecordedSummary,
  EventDeletedSummary,
  EventEditedSummary,
  EventTypeChangedSummary,
  FoodCreatedSummary,
  FoodChangedSummary,
  FoodDeletedSummary,
  PlanChangedSummary,
  DataImportedSummary,
  ChangedSummary,
] as const;

export const PlainActivitySummary = Schema.Union(PlainSummaries);
export type PlainActivitySummary = typeof PlainActivitySummary.Type;

export const UndoneSummary = Schema.TaggedStruct("Undone", {
  undoneActivityId: ActivityId,
  undoneOperation: Schema.String,
  undoneSummary: Schema.Union([
    ...PlainSummaries,
    Schema.TaggedStruct("Undone", {
      undoneActivityId: ActivityId,
      undoneOperation: Schema.String,
    }).annotate({ description: "Undo of an undo: the write is back." }),
  ]),
}).annotate({ description: "An earlier write was undone." });

export const ActivitySummary = Schema.Union([
  ...PlainSummaries,
  UndoneSummary,
]).annotate({
  description:
    "What a write did, as structured data for the client to render. Unknown tags may be added later; render them with the operation name.",
});
export type ActivitySummary = typeof ActivitySummary.Type;

export const UndoState = Schema.Union([
  Schema.TaggedStruct("UndoAvailable", {}).annotate({
    description:
      "The server kept what this write replaced. Undo still refuses if later writes changed the same data.",
  }),
  Schema.TaggedStruct("Undone", { undoneBy: ActivityId }),
  Schema.TaggedStruct("UndoUnavailable", {
    reason: Schema.Literals(["import", "expired"]).annotate({
      description:
        "import: a backup import replaced everything. expired: the before-image was pruned after the retention period.",
    }),
  }),
]);
export type UndoState = typeof UndoState.Type;

export class ActivityEntry extends Schema.Class<ActivityEntry>("ActivityEntry")(
  {
    id: ActivityId,
    at: Schema.Int.annotate({ description: "Epoch milliseconds, UTC." }),
    actor: ActivityActor,
    operation: Schema.String.annotate({
      description: "The operation, such as MealEntries.create.",
    }),
    summary: ActivitySummary,
    undo: UndoState,
  }
) {}

export const ActivityPageLimit = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 100 })
);

export const ListActivityInput = Schema.Struct({
  before: Schema.optional(Schema.NullOr(ActivityId)).annotate({
    description:
      "Return entries older than this id. Omit or null for the newest.",
  }),
  limit: Schema.optional(ActivityPageLimit).annotate({
    description: "At most this many entries, 1 to 100. Default 50.",
  }),
});
export type ListActivityInput = typeof ListActivityInput.Encoded;

export class ActivityPage extends Schema.Class<ActivityPage>("ActivityPage")({
  entries: Schema.Array(ActivityEntry).annotate({
    description: "Newest first.",
  }),
  nextBefore: Schema.NullOr(ActivityId).annotate({
    description: "Pass as before for the next page; null at the end.",
  }),
}) {}

export const ActivityIdInput = Schema.Struct({ activityId: ActivityId });
export type ActivityIdInput = typeof ActivityIdInput.Encoded;

export class UndidActivity extends Schema.Class<UndidActivity>("UndidActivity")(
  {
    undone: ActivityEntry.annotate({
      description: "The entry that was undone, now in the Undone state.",
    }),
    undoActivityId: ActivityId.annotate({
      description:
        "The new entry recording the undo, readable with ActivityLog.get. Undoing it redoes.",
    }),
  }
) {}

export const UndoConflict = Schema.Struct({
  table: Schema.String,
  key: Schema.String,
  changedBy: Schema.NullOr(ActivityId).annotate({
    description:
      "The later write that changed this row, null when it was not recorded (an import).",
  }),
});

export class ActivityNotFound extends Schema.TaggedError<ActivityNotFound>()(
  "ActivityNotFound",
  { activityId: ActivityId }
) {}

export const UndoRefusalReason = Schema.Literals([
  "already-undone",
  "not-undoable",
  "changed-since",
  "would-break-references",
  "would-collide",
  "not-own-write",
]).annotate({
  description:
    "already-undone: undo the undo instead. not-undoable: an import or an expired entry. changed-since: later writes changed the same rows. would-break-references: later data refers to what the undo would remove. would-collide: restoring would duplicate later data. not-own-write: an agent token may undo only its own writes.",
});
export type UndoRefusalReason = typeof UndoRefusalReason.Type;

export class UndoRefused extends Schema.TaggedError<UndoRefused>()(
  "UndoRefused",
  {
    activityId: ActivityId,
    reason: UndoRefusalReason,
    message: Schema.String,
    conflicts: Schema.Array(UndoConflict),
  }
) {}
