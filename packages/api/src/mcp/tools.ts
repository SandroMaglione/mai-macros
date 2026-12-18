import {
  NutrientNameSchema,
  PeriodDayAccounting,
  PeriodDayState,
  PeriodNeedsAttention,
  PeriodNutrientSummary,
  PeriodWeight,
} from "@mai/nutrition/period-summary";
import { DailyLogMode, NutrientTargetSemantics } from "@mai/nutrition/domain";
import { TargetOverageToleranceFraction } from "@mai/nutrition/reporting";
import { Context, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";

import { CurrentCaller } from "../caller.ts";
import { ToolRefused } from "./errors.ts";

const InputText = Schema.String.check(Schema.isMaxLength(200));

const NoteText = Schema.String.check(Schema.isMaxLength(500));

const DateInput = Schema.String.check(Schema.isMaxLength(32)).annotate({
  description:
    "The diary day: YYYY-MM-DD, or today or yesterday. Omit for today. Today is the owner's day in the time zone stored on the server, not yours.",
});

const MealInput = InputText.annotate({
  description:
    "The meal by the name the owner's plan uses, such as Lunch, in any letter case. Omit it when the owner did not say: the server then picks the meal the current time belongs to in the owner's time zone, and the result says so.",
});

const IdempotencyKey = Schema.String.check(
  Schema.isMinLength(8),
  Schema.isMaxLength(128)
).annotate({
  description:
    "A fresh unique string, such as a UUID, for each distinct action. Send the same key again only to retry the same call: the server then returns the first result and records nothing twice, even when the first response was lost.",
});

const AmountAccuracy = Schema.Literals(["measured", "estimated"]).annotate({
  description:
    "measured: the owner stated, weighed or read the amount. estimated: you judged it, for example from a photo. Never send measured for an amount you guessed.",
});

const NutrientAccuracy = Schema.Literals(["recorded", "estimated"]).annotate({
  description:
    "recorded: the values come from a label, a menu or the owner. estimated: you approximated them.",
});

const Amount = Schema.Number.annotate({
  description: "A positive number.",
});

export const Nutrients = Schema.Struct({
  energyKcal: Schema.NullOr(Schema.Number),
  proteinGrams: Schema.NullOr(Schema.Number),
  carbsGrams: Schema.NullOr(Schema.Number),
  fatGrams: Schema.NullOr(Schema.Number),
  fiberGrams: Schema.NullOr(Schema.Number),
  sugarGrams: Schema.NullOr(Schema.Number),
  saturatedFatGrams: Schema.NullOr(Schema.Number),
  saltGrams: Schema.NullOr(Schema.Number),
}).annotate({
  description:
    "Sums of the known values, rounded. Null means unknown, which is not zero.",
});
export type Nutrients = typeof Nutrients.Type;

export const RecordedEntry = Schema.Struct({
  entryId: Schema.String,
  kind: Schema.Literals(["catalog", "one-off"]),
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  foodId: Schema.NullOr(Schema.String),
  amount: Schema.String.annotate({
    description: "The amount as recorded, such as 150 g or 2 × Slice (30 g).",
  }),
  grams: Schema.NullOr(Schema.Number),
  amountAccuracy: Schema.Literals(["measured", "estimated", "unspecified"]),
  nutrientsEstimated: Schema.Boolean,
  nutrients: Nutrients,
  loggedByThisConnection: Schema.Boolean.annotate({
    description: "Only these entries can be edited or deleted with this tool.",
  }),
});
export type RecordedEntry = typeof RecordedEntry.Type;

const OnTargetBand = `The Mai app counts a day as on target for a nutrient when its total is inside a band: for a minimum target, from the target up to ${Math.round(TargetOverageToleranceFraction * 100)}% above it; for a maximum target, anything up to the target.`;

export const TargetProgress = Schema.Struct({
  nutrient: NutrientNameSchema,
  target: Schema.Number,
  semantics: NutrientTargetSemantics.annotate({
    description:
      "minimum: eat at least the target. maximum: stay at or below it.",
  }),
  onTargetFrom: Schema.NullOr(Schema.Number).annotate({
    description:
      "The lowest total that is on target. Null for a maximum target.",
  }),
  onTargetUpTo: Schema.Number.annotate({
    description: "The highest total that is still on target.",
  }),
  consumed: Schema.Number,
  remaining: Schema.Number.annotate({
    description:
      "Target minus consumed, as the app shows it: what is left to eat, negative when consumed is past the target itself.",
  }),
  status: Schema.Literals(["below", "inside", "above"]).annotate({
    description:
      "Where consumed is against the band from onTargetFrom to onTargetUpTo: below it, inside it (on target), or above it. The app marks the nutrient over when this is above.",
  }),
  outsideBy: Schema.NullOr(Schema.Number).annotate({
    description:
      "How far consumed is outside the band: below onTargetFrom or above onTargetUpTo. The app shows this number on the nutrient. Null when inside.",
  }),
  complete: Schema.Boolean.annotate({
    description:
      "False when an entry of the day has no known value for this nutrient, so consumed is a lower bound.",
  }),
  text: Schema.String.annotate({
    description: "One sentence for the owner, saying what the app shows.",
  }),
}).annotate({ description: OnTargetBand });
export type TargetProgress = typeof TargetProgress.Type;

export const MealView = Schema.Struct({
  meal: Schema.String,
  mealId: Schema.String,
  entries: Schema.Array(RecordedEntry),
  totals: Nutrients,
});
export type MealView = typeof MealView.Type;

export const DayView = Schema.Struct({
  date: Schema.String,
  weekday: Schema.String,
  isToday: Schema.Boolean,
  mode: DailyLogMode,
  planName: Schema.String,
  meals: Schema.Array(MealView),
  totals: Nutrients,
  estimatedEnergyKcal: Schema.Number.annotate({
    description: "The part of the day's energy that is estimated.",
  }),
  targets: Schema.Array(TargetProgress),
  weightKilograms: Schema.NullOr(Schema.Number),
  waterLitres: Schema.NullOr(Schema.Number).annotate({
    description: "Litres of water drunk. Null when not recorded.",
  }),
  events: Schema.Array(Schema.String).annotate({
    description: "Events recorded on the day, such as a walk.",
  }),
  eventTypes: Schema.Array(Schema.String).annotate({
    description: "The events the owner tracks, for record_event.",
  }),
});
export type DayView = typeof DayView.Type;

export const FoodMatch = Schema.Struct({
  foodId: Schema.String,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  per: Schema.Literals(["100 g", "100 ml"]),
  nutrients: Nutrients,
  portions: Schema.Array(
    Schema.Struct({
      portionId: Schema.String,
      name: Schema.String,
      size: Schema.String,
    })
  ),
  lastLogged: Schema.NullOr(Schema.String),
});
export type FoodMatch = typeof FoodMatch.Type;

const Receipt = {
  activityId: Schema.Number.annotate({
    description: "The activity to pass to undo to reverse this write.",
  }),
  replayed: Schema.Boolean.annotate({
    description:
      "True when this idempotency key was used before and nothing new was recorded.",
  }),
  summary: Schema.String.annotate({
    description: "One sentence you can relay to the owner.",
  }),
};

export const LoggedMeal = Schema.Struct({
  date: Schema.String,
  meal: Schema.String,
  mealResolvedFrom: Schema.Literals(["named", "time-of-day"]),
  recorded: Schema.Array(RecordedEntry),
  mealTotals: Nutrients,
  dayTotals: Nutrients,
  targets: Schema.Array(TargetProgress),
  ...Receipt,
});
export type LoggedMeal = typeof LoggedMeal.Type;

export const ChangedEntry = Schema.Struct({
  date: Schema.String,
  meal: Schema.String,
  entry: RecordedEntry,
  previous: Schema.NullOr(RecordedEntry),
  dayTotals: Nutrients,
  targets: Schema.Array(TargetProgress),
  ...Receipt,
});
export type ChangedEntry = typeof ChangedEntry.Type;

export const SavedWeight = Schema.Struct({
  date: Schema.String,
  weightKilograms: Schema.Number,
  ...Receipt,
});
export type SavedWeight = typeof SavedWeight.Type;

export const AddedWater = Schema.Struct({
  date: Schema.String,
  addedLitres: Schema.Number,
  waterLitres: Schema.Number.annotate({
    description: "The day's water in litres after this write.",
  }),
  ...Receipt,
});
export type AddedWater = typeof AddedWater.Type;

export const RecordedEvent = Schema.Struct({
  date: Schema.String,
  event: Schema.String,
  ...Receipt,
});
export type RecordedEvent = typeof RecordedEvent.Type;

export const CreatedFood = Schema.Struct({
  food: FoodMatch,
  ...Receipt,
});
export type CreatedFood = typeof CreatedFood.Type;

export const UndoneWrite = Schema.Struct({
  undoneActivityId: Schema.Number.annotate({
    description: "The activity that was reversed.",
  }),
  undone: Schema.String.annotate({
    description: "What that activity had recorded, in words.",
  }),
  redid: Schema.Boolean.annotate({
    description:
      "True when the reversed activity was itself an undo, so its write is back.",
  }),
  activityId: Schema.Number.annotate({
    description:
      "This undo's own activity. Call undo with it to reverse this undo, which brings the write back.",
  }),
  replayed: Receipt.replayed,
  summary: Receipt.summary,
});
export type UndoneWrite = typeof UndoneWrite.Type;

export const ActivityItem = Schema.Struct({
  activityId: Schema.Number,
  at: Schema.String.annotate({
    description: "Local date and time in the owner's time zone.",
  }),
  title: Schema.String,
  detail: Schema.String,
  undo: Schema.Literals(["available", "undone", "unavailable"]).annotate({
    description:
      "available: undo can reverse it. undone: it was reversed already, by this connection or by the owner. unavailable: it can no longer be reversed.",
  }),
});
export type ActivityItem = typeof ActivityItem.Type;

export const PeriodNutrientView = Schema.Struct({
  ...PeriodNutrientSummary.fields,
  onTargetFrom: Schema.NullOr(Schema.Number).annotate({
    description:
      "The lowest daily total that is on target for averageTarget. Null for a maximum target or without a target.",
  }),
  onTargetUpTo: Schema.NullOr(Schema.Number).annotate({
    description:
      "The highest daily total that is still on target for averageTarget. Null without a target.",
  }),
}).annotate({
  description: `${OnTargetBand} onTargetDayCount, aboveDayCount and belowDayCount count counted days against that band.`,
});
export type PeriodNutrientView = typeof PeriodNutrientView.Type;

export const MaintenanceView = Schema.Struct({
  estimate: Schema.NullOr(
    Schema.Struct({
      maintenanceKcalPerDay: Schema.Number,
      averageIntakeKcal: Schema.Number,
      intakeDayCount: Schema.Number,
      weightChangeKilograms: Schema.Number,
      weightSpanDays: Schema.Number,
      weighInCount: Schema.Number,
      energyBalanceKcalPerDay: Schema.Number,
      energyPerKilogramKcal: Schema.Number,
      estimatedEnergyShare: Schema.Number,
    })
  ).annotate({
    description:
      "The estimated maintenance energy and what it is based on. Null when it cannot be computed yet; missing says why.",
  }),
  missing: Schema.Array(
    Schema.Struct({
      reason: Schema.Literals([
        "weigh-ins-span-too-short",
        "too-few-counted-days",
        "too-few-weigh-ins",
        "too-much-estimated",
      ]),
      text: Schema.String,
    })
  ),
});
export type MaintenanceView = typeof MaintenanceView.Type;

export const PeriodSummaryView = Schema.Struct({
  startDate: Schema.String,
  endDate: Schema.String,
  today: Schema.String,
  accounting: PeriodDayAccounting,
  nutrients: Schema.Record(NutrientNameSchema, PeriodNutrientView),
  weight: PeriodWeight,
  maintenance: MaintenanceView,
  maintenanceExplanation: Schema.String,
  needsAttention: PeriodNeedsAttention,
  days: Schema.Array(
    Schema.Struct({
      date: Schema.String,
      state: PeriodDayState,
      energyKcal: Schema.NullOr(Schema.Number),
    })
  ),
});
export type PeriodSummaryView = typeof PeriodSummaryView.Type;

export const RepeatableMeals = Schema.Struct({
  date: Schema.String,
  meals: Schema.Array(
    Schema.Struct({
      meal: Schema.String,
      previous: Schema.NullOr(
        Schema.Struct({
          date: Schema.String,
          meal: Schema.String,
          items: Schema.Array(Schema.String),
          energyKcal: Schema.NullOr(Schema.Number),
        })
      ),
      usual: Schema.NullOr(
        Schema.Struct({
          items: Schema.Array(Schema.String),
          matchingDays: Schema.Number,
          windowDays: Schema.Number,
        })
      ),
    })
  ),
});
export type RepeatableMeals = typeof RepeatableMeals.Type;

export const PlanTarget = Schema.Struct({
  nutrient: NutrientNameSchema,
  target: Schema.Number,
  semantics: NutrientTargetSemantics.annotate({
    description:
      "minimum: eat at least the target. maximum: stay at or below it.",
  }),
});
export type PlanTarget = typeof PlanTarget.Type;

export const PlanView = Schema.Struct({
  planId: Schema.String,
  name: Schema.String,
  active: Schema.Boolean.annotate({
    description: "True for the active plan, which new days start with.",
  }),
  inUse: Schema.Boolean.annotate({
    description:
      "True when diary days use this plan. Editing a plan in use saves a new version under a new name, and the days that used it keep the old one.",
  }),
  meals: Schema.Array(Schema.String).annotate({
    description: "The plan's meals in the order of the day.",
  }),
  targets: Schema.Array(PlanTarget).annotate({
    description: "Daily targets. Energy follows from protein, carbs and fat.",
  }),
});
export type PlanView = typeof PlanView.Type;

export const PlanList = Schema.Struct({
  plans: Schema.Array(PlanView),
});
export type PlanList = typeof PlanList.Type;

export const SavedPlan = Schema.Struct({
  plan: PlanView,
  previousPlanId: Schema.NullOr(Schema.String).annotate({
    description:
      "For an edit that saved a new version, the version the days before keep. Null otherwise.",
  }),
  activityId: Schema.Number.annotate({
    description: "The activity to pass to undo to reverse this write.",
  }),
  replayed: Schema.Boolean.annotate({
    description:
      "True when this idempotency key was used before and nothing new was recorded.",
  }),
  summary: Schema.String.annotate({
    description: "One sentence you can relay to the owner.",
  }),
});
export type SavedPlan = typeof SavedPlan.Type;

export const SetDayPlanResult = Schema.Struct({
  date: Schema.String,
  planName: Schema.String,
  previousPlanName: Schema.NullOr(Schema.String),
  movedEntries: Schema.Number.annotate({
    description: "How many of the day's entries moved to another meal.",
  }),
  active: Schema.Boolean.annotate({
    description: "True when the plan is now the active plan for new days.",
  }),
  meals: Schema.Array(MealView),
  targets: Schema.Array(TargetProgress),
  activityId: Schema.Number.annotate({
    description: "The activity to pass to undo to reverse this write.",
  }),
  replayed: Schema.Boolean.annotate({
    description:
      "True when this idempotency key was used before and nothing new was recorded.",
  }),
  summary: Schema.String.annotate({
    description: "One sentence you can relay to the owner.",
  }),
});
export type SetDayPlanResult = typeof SetDayPlanResult.Type;

export const CatalogEntryInput = Schema.Struct({
  kind: Schema.Literal("catalog"),
  foodId: InputText.annotate({
    description: "A foodId from search_foods.",
  }),
  grams: Schema.optional(Amount).annotate({
    description: "The amount in grams. Give grams, milliliters or portion.",
  }),
  milliliters: Schema.optional(Amount),
  portion: Schema.optional(InputText).annotate({
    description: "A portion name or portionId the food lists, such as Slice.",
  }),
  count: Schema.optional(Amount).annotate({
    description: "How many portions. Default 1.",
  }),
  amountAccuracy: AmountAccuracy,
});
export type CatalogEntryInput = typeof CatalogEntryInput.Type;

const OneOffNutrientFields = {
  energyKcal: Schema.Number,
  proteinGrams: Schema.optional(Schema.Number),
  carbsGrams: Schema.optional(Schema.Number),
  fatGrams: Schema.optional(Schema.Number),
  fiberGrams: Schema.optional(Schema.Number),
  sugarGrams: Schema.optional(Schema.Number),
  saturatedFatGrams: Schema.optional(Schema.Number),
  saltGrams: Schema.optional(Schema.Number),
};

export const OneOffEntryInput = Schema.Struct({
  kind: Schema.Literal("one-off"),
  name: InputText,
  amountDescription: InputText.annotate({
    description: "The amount in words, such as 1 bowl or about 300 g.",
  }),
  ...OneOffNutrientFields,
  nutrientAccuracy: NutrientAccuracy,
  note: Schema.optional(NoteText),
}).annotate({
  description:
    "Values for the whole amount eaten, not per 100 g. Leave out a nutrient you do not know; it is stored as unknown, not zero.",
});
export type OneOffEntryInput = typeof OneOffEntryInput.Type;

export const EntryInput = Schema.Union([CatalogEntryInput, OneOffEntryInput]);
export type EntryInput = typeof EntryInput.Type;

const ReadAnnotations = Context.make(Tool.Readonly, true).pipe(
  Context.add(Tool.Destructive, false),
  Context.add(Tool.Idempotent, true),
  Context.add(Tool.OpenWorld, false)
);

const _writeAnnotations = (destructive: boolean) =>
  Context.make(Tool.Readonly, false).pipe(
    Context.add(Tool.Destructive, destructive),
    Context.add(Tool.Idempotent, true),
    Context.add(Tool.OpenWorld, false)
  );

const AddingAnnotations = _writeAnnotations(false);

const ChangingAnnotations = _writeAnnotations(true);

export const SearchFoods = Tool.make("search_foods", {
  description:
    "Search the owner's food catalog by name or brand, before logging a catalog food or creating one. The catalog holds only foods the owner or an agent added, so no match is normal: then create the food with create_food, or log a one-off. Returns the best matches with nutrients per 100 g (or 100 ml) and the named portions each food has. Prefer a match here to a one-off entry.",
  parameters: Schema.Struct({
    query: InputText.annotate({
      description: "Words of the name or brand, such as greek yogurt.",
    }),
    limit: Schema.optional(Schema.Number).annotate({
      description: "Maximum results, 1 to 20. Default 8.",
    }),
  }),
  success: Schema.Struct({ foods: Schema.Array(FoodMatch) }),
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Search foods")
  .annotateMerge(ReadAnnotations);

export const GetDay = Tool.make("get_day", {
  description:
    "One diary day: entries by meal, totals, the day's targets with what remains, weight, water and events. The result names the resolved date.",
  parameters: Schema.Struct({ date: Schema.optional(DateInput) }),
  success: DayView,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Get day")
  .annotateMerge(ReadAnnotations);

export const GetPeriodSummary = Tool.make("get_period_summary", {
  description:
    "Averages over a period: nutrients per counted day, days on target, the weight trend, and the maintenance estimate, or the reasons it cannot be computed yet. Only past eating days with entries are counted; today is in progress.",
  parameters: Schema.Struct({
    period: Schema.Literals([
      "this-week",
      "last-week",
      "last-7-days",
      "last-30-days",
      "this-month",
      "last-month",
      "range",
    ]),
    startDate: Schema.optional(InputText).annotate({
      description: "YYYY-MM-DD, only with period range.",
    }),
    endDate: Schema.optional(InputText).annotate({
      description: "YYYY-MM-DD, only with period range.",
    }),
  }),
  success: PeriodSummaryView,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Get period summary")
  .annotateMerge(ReadAnnotations);

export const ListRepeatableMeals = Tool.make("list_repeatable_meals", {
  description:
    "For each meal of a day's plan, the most recent earlier meal with entries and the usual meal of recent days, so you can offer repeat_meal instead of logging item by item.",
  parameters: Schema.Struct({ date: Schema.optional(DateInput) }),
  success: RepeatableMeals,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "List repeatable meals")
  .annotateMerge(ReadAnnotations);

export const RecentActivity = Tool.make("recent_activity", {
  description:
    "The latest writes made through this connection, newest first, with their activity ids for undo. Its undos are listed too, titled Undo or Redo, with the activity they reversed.",
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Number).annotate({
      description: "1 to 50. Default 10.",
    }),
  }),
  success: Schema.Struct({ entries: Schema.Array(ActivityItem) }),
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Recent activity")
  .annotateMerge(ReadAnnotations);

export const LogMeal = Tool.make("log_meal", {
  description:
    "Record one or more entries in one meal of one day, in a single write. An entry is a catalog food (a foodId from search_foods with grams, milliliters or a named portion) or a one-off with its own name and nutrients for the whole amount. Mark each amount honestly: measured only when the owner stated, weighed or read it; estimated when you judged it from a photo or a description. Never record a guessed amount as measured. When a photo does not show the amount clearly, ask the owner instead of inventing one. The result has what was recorded, the meal's and the day's new totals, what remains against the targets, and the activityId to undo it.",
  parameters: Schema.Struct({
    date: Schema.optional(DateInput),
    meal: Schema.optional(MealInput),
    time: Schema.optional(InputText).annotate({
      description:
        "HH:MM in the owner's local time, when the owner said when they ate but not which meal.",
    }),
    entries: Schema.Array(EntryInput).annotate({
      description: "1 to 20 entries.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedMeal,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Log meal")
  .annotateMerge(AddingAnnotations);

export const RepeatMeal = Tool.make("repeat_meal", {
  description:
    "Copy every entry of a meal on an earlier day into a meal of another day (today by default), with the same amounts and accuracy. Use list_repeatable_meals to find one.",
  parameters: Schema.Struct({
    fromDate: DateInput,
    fromMeal: InputText.annotate({
      description: "The source meal's name on fromDate.",
    }),
    date: Schema.optional(DateInput),
    meal: Schema.optional(MealInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedMeal,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Repeat meal")
  .annotateMerge(AddingAnnotations);

export const LogWeight = Tool.make("log_weight", {
  description:
    "Record the owner's body weight for a day. A day the owner already recorded cannot be changed here.",
  parameters: Schema.Struct({
    kilograms: Schema.Number,
    date: Schema.optional(DateInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedWeight,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Log weight")
  .annotateMerge(AddingAnnotations);

export const AddWater = Tool.make("add_water", {
  description:
    "Add litres of water the owner drank to a day, in steps of 0.25 litres (250 ml), as the Mai app counts water. It only adds; it never lowers the day's water.",
  parameters: Schema.Struct({
    litres: Schema.Number.annotate({
      description: "Litres to add: 0.25 to 5, in steps of 0.25 (250 ml each).",
    }),
    date: Schema.optional(DateInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: AddedWater,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Add water")
  .annotateMerge(AddingAnnotations);

export const RecordEventTool = Tool.make("record_event", {
  description:
    "Record one of the events the owner tracks (get_day lists them in eventTypes) on a day: now for today, or on an earlier day.",
  parameters: Schema.Struct({
    event: InputText.annotate({
      description: "The event's name, as get_day lists it.",
    }),
    date: Schema.optional(DateInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: RecordedEvent,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Record event")
  .annotateMerge(AddingAnnotations);

export const CreateFood = Tool.make("create_food", {
  description:
    "Add a food to the owner's catalog: values per 100 g (or per 100 ml) from its nutrition label, or from reliable nutrition data for a food without one, such as fruit; the brand when it has one; and optionally the serving size as a named portion. Search the catalog first. When a food with the same name and brand exists, this refuses and names it; set confirmedDistinct only when the owner confirms it is a different product.",
  parameters: Schema.Struct({
    name: InputText,
    brand: Schema.optional(InputText),
    per: Schema.optional(Schema.Literals(["100 g", "100 ml"])).annotate({
      description: "What the values refer to. Default 100 g.",
    }),
    energyKcal: Schema.Number,
    proteinGrams: Schema.Number,
    carbsGrams: Schema.Number,
    fatGrams: Schema.Number,
    fiberGrams: Schema.optional(Schema.Number),
    sugarGrams: Schema.optional(Schema.Number),
    saturatedFatGrams: Schema.optional(Schema.Number),
    saltGrams: Schema.optional(Schema.Number),
    servingName: Schema.optional(InputText).annotate({
      description: "The label's serving, such as Bar or Slice.",
    }),
    servingGrams: Schema.optional(Schema.Number).annotate({
      description: "The serving size in grams (or ml).",
    }),
    confirmedDistinct: Schema.optional(Schema.Boolean),
    idempotencyKey: IdempotencyKey,
  }),
  success: CreatedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Create food")
  .annotateMerge(AddingAnnotations);

export const EditEntry = Tool.make("edit_entry", {
  description:
    "Change the amount of an entry this connection recorded (loggedByThisConnection in get_day), or a one-off's description and values. Entries the owner recorded cannot be changed here.",
  parameters: Schema.Struct({
    entryId: InputText,
    grams: Schema.optional(Amount),
    milliliters: Schema.optional(Amount),
    portion: Schema.optional(InputText),
    count: Schema.optional(Amount),
    amountAccuracy: Schema.optional(AmountAccuracy),
    name: Schema.optional(InputText),
    amountDescription: Schema.optional(InputText),
    energyKcal: Schema.optional(Schema.Number),
    proteinGrams: Schema.optional(Schema.Number),
    carbsGrams: Schema.optional(Schema.Number),
    fatGrams: Schema.optional(Schema.Number),
    fiberGrams: Schema.optional(Schema.Number),
    sugarGrams: Schema.optional(Schema.Number),
    saturatedFatGrams: Schema.optional(Schema.Number),
    saltGrams: Schema.optional(Schema.Number),
    nutrientAccuracy: Schema.optional(NutrientAccuracy),
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Edit entry")
  .annotateMerge(ChangingAnnotations);

export const DeleteEntry = Tool.make("delete_entry", {
  description:
    "Delete an entry this connection recorded. Entries the owner recorded cannot be deleted here. Undo brings it back.",
  parameters: Schema.Struct({
    entryId: InputText,
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Delete entry")
  .annotateMerge(ChangingAnnotations);

export const UndoWrite = Tool.make("undo", {
  description:
    "Reverse a write this connection made. With activityId, it reverses that activity; when the activity is itself an undo, that redoes the write it had undone. Without activityId, it reverses this connection's latest write that is not an undo and that this connection has not undone yet, so calling it again steps back one more write; it never redoes. To redo, call undo with the activityId of the undo, which every undo answer gives. It refuses, with the reason, when the owner changed or undid the same data in the Mai app.",
  parameters: Schema.Struct({
    activityId: Schema.optional(Schema.Number).annotate({
      description:
        "An activityId from a write's answer or from recent_activity. Omit to step back over this connection's latest write.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: UndoneWrite,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Undo")
  .annotateMerge(ChangingAnnotations);

const PlanInput = InputText.annotate({
  description: "A plan by its name, in any letter case, or its planId.",
});

const PlanMealsInput = Schema.Array(InputText).annotate({
  description:
    "The plan's meal names in the order of the day, such as Breakfast, Lunch, Dinner. 1 to 10 meals, each name once.",
});

const TargetGrams = Schema.Number.annotate({
  description: "Grams per day, 0 or more.",
});

const OptionalTargetGrams = Schema.NullOr(Schema.Number).annotate({
  description: "Grams per day, 0 or more. null removes the target.",
});

const TargetSemanticsInput = Schema.Struct({
  energyKcal: Schema.optional(NutrientTargetSemantics),
  proteinGrams: Schema.optional(NutrientTargetSemantics),
  carbsGrams: Schema.optional(NutrientTargetSemantics),
  fatGrams: Schema.optional(NutrientTargetSemantics),
  fiberGrams: Schema.optional(NutrientTargetSemantics),
  sugarGrams: Schema.optional(NutrientTargetSemantics),
  saturatedFatGrams: Schema.optional(NutrientTargetSemantics),
  saltGrams: Schema.optional(NutrientTargetSemantics),
}).annotate({
  description:
    "Per nutrient, whether its target is a minimum (eat at least) or a maximum (stay at or below). Only the nutrients to change; by default energy, protein, carbs, fat and fiber are minimums and sugar, saturated fat and salt maximums.",
});

export const ListPlans = Tool.make("list_plans", {
  description:
    "The owner's meal plans: each plan's meals in order, its daily targets, whether it is the active plan new days start with, and whether diary days use it. get_day names the plan of a day.",
  success: PlanList,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "List plans")
  .annotateMerge(ReadAnnotations);

export const CreatePlan = Tool.make("create_plan", {
  description:
    "Create a meal plan: its meals and daily targets. Creating a plan changes no day and not the active plan; use set_day_plan to put it on a day. Confirm the meals and targets with the owner before creating it.",
  parameters: Schema.Struct({
    name: InputText.annotate({
      description: "A name no other plan has, at most 60 characters.",
    }),
    meals: PlanMealsInput,
    proteinTargetGrams: TargetGrams,
    carbsTargetGrams: TargetGrams,
    fatTargetGrams: TargetGrams,
    fiberTargetGrams: Schema.optional(TargetGrams),
    sugarTargetGrams: Schema.optional(TargetGrams),
    saturatedFatTargetGrams: Schema.optional(TargetGrams),
    saltTargetGrams: Schema.optional(TargetGrams),
    targetSemantics: Schema.optional(TargetSemanticsInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedPlan,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Create plan")
  .annotateMerge(AddingAnnotations);

export const EditPlan = Tool.make("edit_plan", {
  description:
    "Change a meal plan's name, meals or targets; leave out what stays the same. A plan that diary days use (inUse in list_plans) is not changed in place: the edit saves a new version, which needs a new name, and the days that used the old version keep it. The edit changes no day: use set_day_plan to put the new version on a day. When the edited plan was the active plan, the new version becomes the active plan.",
  parameters: Schema.Struct({
    plan: PlanInput,
    name: Schema.optional(InputText).annotate({
      description: "The new name, at most 60 characters.",
    }),
    meals: Schema.optional(PlanMealsInput),
    proteinTargetGrams: Schema.optional(TargetGrams),
    carbsTargetGrams: Schema.optional(TargetGrams),
    fatTargetGrams: Schema.optional(TargetGrams),
    fiberTargetGrams: Schema.optional(OptionalTargetGrams),
    sugarTargetGrams: Schema.optional(OptionalTargetGrams),
    saturatedFatTargetGrams: Schema.optional(OptionalTargetGrams),
    saltTargetGrams: Schema.optional(OptionalTargetGrams),
    targetSemantics: Schema.optional(TargetSemanticsInput),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedPlan,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Edit plan")
  .annotateMerge(ChangingAnnotations);

export const SetDayPlan = Tool.make("set_day_plan", {
  description:
    "Put a meal plan on a diary day, which sets the day's meals and targets. When the day already has entries, say in mealMoves where each meal's entries go: every meal of the day's current plan that has entries needs a move to a meal of the new plan. Entries move unchanged, with their amounts and accuracy. When the day is today, the plan also becomes the active plan, which the next days start with. Undo reverses the whole change.",
  parameters: Schema.Struct({
    date: Schema.optional(DateInput),
    plan: PlanInput,
    mealMoves: Schema.optional(
      Schema.Array(
        Schema.Struct({
          from: InputText.annotate({
            description: "A meal of the day's current plan, by name.",
          }),
          to: InputText.annotate({
            description: "A meal of the new plan, by name.",
          }),
        })
      )
    ).annotate({
      description:
        "Where the entries of each meal go. get_day lists the day's meals and entries; list_plans the new plan's meals.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: SetDayPlanResult,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Set day plan")
  .annotateMerge(ChangingAnnotations);

export const ReadTools = Toolkit.make(
  SearchFoods,
  GetDay,
  GetPeriodSummary,
  ListRepeatableMeals,
  RecentActivity,
  ListPlans
);

export const WriteTools = Toolkit.make(
  LogMeal,
  RepeatMeal,
  LogWeight,
  AddWater,
  RecordEventTool,
  CreateFood,
  EditEntry,
  DeleteEntry,
  CreatePlan,
  EditPlan,
  SetDayPlan,
  UndoWrite
);

export const WriteToolNames: readonly string[] = Object.keys(WriteTools.tools);
