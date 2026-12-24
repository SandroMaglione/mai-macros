import {
  NutrientNameSchema,
  PeriodDayAccounting,
  PeriodDayState,
  PeriodNeedsAttention,
  PeriodNutrientSummary,
  PeriodWeight,
} from "@mai/nutrition/period-summary";
import {
  CurrencyCode,
  DailyLogMode,
  MeasurementUnit,
  NutrientTargetSemantics,
} from "@mai/nutrition/domain";
import { TargetOverageToleranceFraction } from "@mai/nutrition/reporting";
import { AttributeKind } from "@mai/event-tracking/attributes";
import { Context, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";

import { CurrentCaller } from "../caller.ts";
import { ToolRefused } from "./errors.ts";

const InputText = Schema.String.check(Schema.isMaxLength(200));

const NoteText = Schema.String.check(Schema.isMaxLength(500));

const DateInput = Schema.String.check(Schema.isMaxLength(32)).annotate({
  description:
    "The diary day: YYYY-MM-DD, or today or yesterday. Omit for today. Today is the owner's day in the time zone stored on the server, not yours. A future day, up to a year ahead, is accepted wherever the tool says so.",
});

const TimeForms =
  "now (today only), HH:MM on a 24-hour clock in the owner's time, ~HH:MM when they only know about when, or morning, afternoon, evening or night when they only know the part of the day";

const TimeInput = Schema.optional(InputText).annotate({
  description: `When it happened: ${TimeForms}. Send now only when they tell you as it happens. Leave it out when they did not say or do not remember: an unknown time is normal, so never guess one.`,
});

const NewTimeInput = Schema.optional(InputText).annotate({
  description: `The new time: ${TimeForms}, or unknown to remove the time.`,
});

const TimeView = Schema.NullOr(Schema.String).annotate({
  description:
    "When it happened, where the owner was: HH:MM, ~HH:MM when they only knew about when, or morning, afternoon, evening or night. Null when the time is not known.",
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
  time: TimeView,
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

const TrackerKindView = Schema.Literals(["count", "score", "note"]).annotate({
  description:
    "count: an amount in the tracker's unit, 1 when not said (Trained, Coffee in cups, Stretching in min). A day adds its amounts up. score: a whole number from 1 to 5 (Hunger, Energy). A day averages its scores. note: text only (Decision, Sick, Travel); a note can cover several days.",
});

const AttributeValue = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.Boolean,
]).annotate({
  description:
    "The option's name for a choice, true or false for a yes-no, a number for a number.",
});

export const TrackerAttributeView = Schema.Struct({
  name: Schema.String,
  kind: AttributeKind,
  options: Schema.Array(Schema.String).annotate({
    description: "A choice's options. Empty for the other kinds.",
  }),
  unit: Schema.NullOr(Schema.String),
  minimum: Schema.NullOr(Schema.Number),
  maximum: Schema.NullOr(Schema.Number),
});
export type TrackerAttributeView = typeof TrackerAttributeView.Type;

export const TrackerEntryView = Schema.Struct({
  entryId: Schema.String,
  tracker: Schema.String,
  emoji: Schema.String,
  kind: TrackerKindView,
  date: Schema.String.annotate({
    description: "The day of the entry, or the first day of a period.",
  }),
  endDate: Schema.NullOr(Schema.String).annotate({
    description:
      "The last day of a period that has ended. Null for a single day and for an ongoing period.",
  }),
  ongoing: Schema.Boolean.annotate({
    description:
      "True for a period that has not ended yet, such as being sick. end_tracker_period ends it.",
  }),
  value: Schema.NullOr(Schema.Number).annotate({
    description:
      "The amount of a count or the score. Null for a note, and for a count tapped without an amount, which counts as 1.",
  }),
  valueText: Schema.String.annotate({
    description:
      "The value as the app shows it, such as 2 cups, 1h 40 or 4/5. Empty when there is none.",
  }),
  note: Schema.NullOr(Schema.String),
  time: TimeView,
  attributes: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      value: AttributeValue,
      unit: Schema.NullOr(Schema.String),
    })
  ).annotate({
    description:
      "The entry's values for its tracker's attributes, such as Type espresso. Only the ones that were given.",
  }),
});
export type TrackerEntryView = typeof TrackerEntryView.Type;

export const TrackerView = Schema.Struct({
  name: Schema.String,
  emoji: Schema.String,
  kind: TrackerKindView,
  unit: Schema.NullOr(Schema.String).annotate({
    description:
      "The unit of a count's amount, such as cups or min (minutes). Null for a plain count, a score or a note.",
  }),
  tapAmount: Schema.NullOr(Schema.Number).annotate({
    description:
      "For a count, the amount one tap in the app records. Null means 1.",
  }),
  attributes: Schema.Array(TrackerAttributeView).annotate({
    description:
      "The details an entry of this tracker can carry, always optional, such as Type (espresso or americano). log_tracker takes their values.",
  }),
  archived: Schema.Boolean,
  lastEntryDate: Schema.NullOr(Schema.String),
  ongoing: Schema.Array(TrackerEntryView).annotate({
    description: "This tracker's periods that have not ended.",
  }),
});
export type TrackerView = typeof TrackerView.Type;

export const TrackerList = Schema.Struct({
  trackers: Schema.Array(TrackerView),
});
export type TrackerList = typeof TrackerList.Type;

export const TrackerRangeView = Schema.Struct({
  tracker: Schema.String,
  emoji: Schema.String,
  kind: TrackerKindView,
  days: Schema.Number.annotate({
    description:
      "Days of the range with at least one entry, counting every day a period covers.",
  }),
  entries: Schema.Number,
  total: Schema.NullOr(Schema.Number).annotate({
    description: "The sum of a count's amounts. Null for scores and notes.",
  }),
  average: Schema.NullOr(Schema.Number).annotate({
    description: "The average score. Null for counts and notes.",
  }),
  text: Schema.String.annotate({
    description: "One line for the owner, such as Trained on 5 of 7 days.",
  }),
});
export type TrackerRangeView = typeof TrackerRangeView.Type;

export const DayStatus = Schema.Literals([
  "eating",
  "fasting",
  "not-recorded",
  "no-record",
]).annotate({
  description:
    "eating: food is logged and counts in averages. fasting: the owner ate nothing on purpose. not-recorded: the food log is missing or partial, so the day stays out of averages. no-record: the owner did not open this day.",
});
export type DayStatus = typeof DayStatus.Type;

export const TimelineFood = Schema.Struct({
  type: Schema.Literal("food"),
  time: TimeView,
  meal: Schema.String,
  entryId: Schema.String,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  amount: Schema.String,
  estimated: Schema.Boolean.annotate({
    description: "True when the amount or the values are estimated.",
  }),
  energyKcal: Schema.NullOr(Schema.Number),
  nutrients: Schema.optional(Nutrients).annotate({
    description: "Only when the call asked for nutrients.",
  }),
});
export type TimelineFood = typeof TimelineFood.Type;

export const TimelineTrackerEntry = Schema.Struct({
  type: Schema.Literal("tracker"),
  ...TrackerEntryView.fields,
});
export type TimelineTrackerEntry = typeof TimelineTrackerEntry.Type;

export const TimelineEvent = Schema.Union([TimelineFood, TimelineTrackerEntry]);
export type TimelineEvent = typeof TimelineEvent.Type;

export const TimelineDay = Schema.Struct({
  date: Schema.String,
  weekday: Schema.String,
  status: DayStatus,
  weightKilograms: Schema.NullOr(Schema.Number),
  energyKcal: Schema.NullOr(Schema.Number).annotate({
    description:
      "The day's known energy. Null when there is no food or no known value.",
  }),
  nutrients: Schema.optional(Nutrients).annotate({
    description: "The day's totals, only when the call asked for nutrients.",
  }),
  events: Schema.Array(TimelineEvent).annotate({
    description:
      "Food and single-day tracker entries in the order they happened. A part of the day comes after the clock times in it. Events without a time come last, and say nothing about the order.",
  }),
});
export type TimelineDay = typeof TimelineDay.Type;

export const Timeline = Schema.Struct({
  startDate: Schema.String,
  endDate: Schema.String,
  trackers: Schema.Array(TrackerRangeView).annotate({
    description:
      "Every tracker with entries in the range, summed up over the range.",
  }),
  periods: Schema.Array(TrackerEntryView).annotate({
    description:
      "What was going on for several days and overlaps the range, such as being sick or travelling. They are not repeated in the days.",
  }),
  days: Schema.Array(TimelineDay).annotate({
    description: "Oldest first. Days with nothing recorded are left out.",
  }),
});
export type Timeline = typeof Timeline.Type;

export const DayView = Schema.Struct({
  date: Schema.String,
  weekday: Schema.String,
  isToday: Schema.Boolean,
  mode: DailyLogMode.annotate({
    description:
      "The day's status. A day the owner never opened reads as not-recorded.",
  }),
  planName: Schema.String,
  meals: Schema.Array(MealView),
  totals: Nutrients,
  estimatedEnergyKcal: Schema.Number.annotate({
    description: "The part of the day's energy that is estimated.",
  }),
  targets: Schema.Array(TargetProgress),
  weightKilograms: Schema.NullOr(Schema.Number),
  trackerEntries: Schema.Array(TrackerEntryView).annotate({
    description:
      "Tracker entries of the day, including periods that cover it, such as the Water tracker's litres. list_trackers lists the trackers.",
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

const MeasuredAmount = Schema.Struct({
  amount: Schema.Number,
  unit: MeasurementUnit,
});

export const FoodView = Schema.Struct({
  foodId: Schema.String,
  name: Schema.String,
  brand: Schema.NullOr(Schema.String),
  per: MeasuredAmount.annotate({
    description: "The amount the nutrients refer to, usually 100 g.",
  }),
  nutrients: Nutrients,
  massOfVolume: Schema.NullOr(
    Schema.Struct({ mass: MeasuredAmount, volume: MeasuredAmount })
  ).annotate({
    description:
      "How much a volume of it weighs, so it can be logged in both. Null when not set.",
  }),
  portions: Schema.Array(
    Schema.Struct({
      portionId: Schema.String,
      name: Schema.String,
      size: MeasuredAmount,
      loggedEntries: Schema.Number,
    })
  ),
  prices: Schema.Array(
    Schema.Struct({
      priceId: Schema.String,
      price: Schema.Number,
      currency: Schema.String,
      per: MeasuredAmount,
      current: Schema.Boolean.annotate({
        description: "True for the price the app uses for costs.",
      }),
    })
  ),
  loggedEntries: Schema.Number.annotate({
    description:
      "How many diary entries use this food. Editing its values changes them all.",
  }),
});
export type FoodView = typeof FoodView.Type;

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

export const DeletedWeight = Schema.Struct({
  date: Schema.String,
  weightKilograms: Schema.Number,
  ...Receipt,
});
export type DeletedWeight = typeof DeletedWeight.Type;

export const ChangedDayStatus = Schema.Struct({
  date: Schema.String,
  status: DayStatus,
  previousStatus: DayStatus,
  ...Receipt,
});
export type ChangedDayStatus = typeof ChangedDayStatus.Type;

export const RemovedDay = Schema.Struct({
  date: Schema.String,
  ...Receipt,
});
export type RemovedDay = typeof RemovedDay.Type;

export const ChangedFood = Schema.Struct({
  food: FoodView,
  changedEntries: Schema.Number.annotate({
    description: "Diary entries whose values changed with the food.",
  }),
  ...Receipt,
});
export type ChangedFood = typeof ChangedFood.Type;

export const DeletedFood = Schema.Struct({
  foodId: Schema.String,
  name: Schema.String,
  ...Receipt,
});
export type DeletedFood = typeof DeletedFood.Type;

export const LoggedTrackerEntry = Schema.Struct({
  entry: TrackerEntryView,
  previous: Schema.NullOr(TrackerEntryView).annotate({
    description: "The entry before an edit. Null for a new entry.",
  }),
  dayText: Schema.NullOr(Schema.String).annotate({
    description:
      "What the tracker's entries of that day add up to, such as Coffee on 2026-12-19: 3 cups. Null for notes.",
  }),
  ...Receipt,
});
export type LoggedTrackerEntry = typeof LoggedTrackerEntry.Type;

export const SavedTracker = Schema.Struct({
  tracker: TrackerView,
  ...Receipt,
});
export type SavedTracker = typeof SavedTracker.Type;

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
  by: Schema.String.annotate({
    description: "Who made the write: the owner in the Mai app, or an agent.",
  }),
  title: Schema.String,
  detail: Schema.String,
  undo: Schema.Literals(["available", "undone", "unavailable"]).annotate({
    description:
      "available: undo can reverse it. undone: it was reversed already. unavailable: it can no longer be reversed.",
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
  periods: Schema.Array(TrackerEntryView).annotate({
    description:
      "What was going on for several days during the range, such as being sick or travelling. Take it into account when you explain the numbers.",
  }),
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
    "One diary day: entries by meal, totals, the day's targets with what remains, weight and tracker entries (water is the Water tracker). The result names the resolved date.",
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
    "The latest changes to the diary, newest first, by the owner and by agents, with their activity ids for undo. Undos are listed too, titled Undo or Redo, with the activity they reversed.",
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
    "Record one or more entries in one meal of one day, in a single write. The day may be a future one when the owner plans ahead, such as a dinner they will eat tomorrow. An entry is a catalog food (a foodId from search_foods with grams, milliliters or a named portion) or a one-off with its own name and nutrients for the whole amount. Mark each amount honestly: measured only when the owner stated, weighed or read it; estimated when you judged it from a photo or a description. Never record a guessed amount as measured. When a photo does not show the amount clearly, ask the owner instead of inventing one. Send time when the owner says when they ate, even roughly; leave it out otherwise. Without meal, the meal is chosen from the clock time, or from the current time for today. A day marked fasting takes no food: when the owner did eat, set the day to eating first with set_day_status. The result has what was recorded, the meal's and the day's new totals, what remains against the targets, and the activityId to undo it.",
  parameters: Schema.Struct({
    date: Schema.optional(DateInput),
    meal: Schema.optional(MealInput),
    time: TimeInput,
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
    "Copy every entry of a meal on today or an earlier day into a meal of another day (today by default, or a future day to plan ahead), with the same amounts and accuracy. The time eaten is not copied: give time for the new entries when the owner said it. Use list_repeatable_meals to find one.",
  parameters: Schema.Struct({
    fromDate: DateInput,
    fromMeal: InputText.annotate({
      description: "The source meal's name on fromDate.",
    }),
    date: Schema.optional(DateInput),
    meal: Schema.optional(MealInput),
    time: TimeInput,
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
    "Record the owner's body weight for today or an earlier day. It replaces the weight of a day that already has one.",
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

const TrackerInput = InputText.annotate({
  description:
    "A tracker by its name as list_trackers gives it, in any letter case.",
});

const EntryAmount = Schema.optional(Schema.Number).annotate({
  description:
    "Only for a count: the amount in the tracker's unit, more than 0. Leave it out when the owner only said it happened; it then counts as 1. For a unit of min, give minutes: 90 for an hour and a half. For a unit of L, such as Water, give litres: 0.5 for half a litre.",
});

const EntryScore = Schema.optional(Schema.Number).annotate({
  description:
    "Only for a score: the whole number from 1 to 5 the owner said. Never infer a score from words like tired or hungry; when the owner gave no number, ask, or record their words as a note.",
});

const EntryNoteInput = NoteText.annotate({
  description:
    "The owner's words in a short sentence, up to 500 characters. A note tracker needs it, unless the entry has attribute values; the others take it when there is something to say. Keep the owner's meaning; do not add your own interpretation.",
});

const AttributeInputs = Schema.optional(
  Schema.Array(
    Schema.Struct({
      name: InputText.annotate({
        description: "The attribute's name as list_trackers gives it.",
      }),
      value: Schema.NullOr(AttributeValue).annotate({
        description:
          "The option's name for a choice, true or false for a yes-no, a number for a number. In an edit, null removes the value.",
      }),
    })
  )
).annotate({
  description:
    "Values for the tracker's own attributes, such as Type espresso. Only what the owner said. A value the tracker does not know is refused, with the ones it has.",
});

const EndDateInput = Schema.String.check(Schema.isMaxLength(32)).annotate({
  description:
    "Only for a note: the last day of the period, YYYY-MM-DD, today or yesterday. It must come after date. For a period that has not ended yet, send ongoing instead, unless the owner knows the last day, such as the end of a planned trip.",
});

export const ListTrackers = Tool.make("list_trackers", {
  description:
    "The owner's trackers: what they record besides food and weight, such as Water, Trained, Coffee, Stretching, Hunger, Decision or Sick. Each tracker has a kind that decides what an entry holds, and can have attributes: structured details such as Type (espresso or americano). Call this before logging, to use the exact names. The answer also lists periods that have not ended, such as being sick.",
  parameters: Schema.Struct({
    includeArchived: Schema.optional(Schema.Boolean).annotate({
      description:
        "Also list archived trackers. edit_tracker brings one back. Default false.",
    }),
  }),
  success: TrackerList,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "List trackers")
  .annotateMerge(ReadAnnotations);

export const GetTimeline = Tool.make("get_timeline", {
  description:
    "What happened, in order, over a range of days: food, tracker entries, weight and each day's status, with a summary of each tracker over the range (days trained, cups of coffee, the average hunger) and the periods, such as a holiday, that overlap it. Use it to see what came before or after something, to answer what happened in a week or a month, and to look back before a decision. For averages, targets and the maintenance estimate, use get_period_summary. Default: the last 7 days up to today.",
  parameters: Schema.Struct({
    startDate: Schema.optional(InputText).annotate({
      description:
        "YYYY-MM-DD, today or yesterday. Default 6 days before endDate.",
    }),
    endDate: Schema.optional(InputText).annotate({
      description:
        "YYYY-MM-DD, today or yesterday. Default today. A future day shows what is already planned, such as a trip.",
    }),
    trackers: Schema.optional(Schema.Array(InputText)).annotate({
      description:
        "Only these trackers, by name. Omit for all of them. Naming trackers leaves food and weight out unless include asks for them.",
    }),
    include: Schema.optional(
      Schema.Array(Schema.Literals(["food", "trackers", "weight"]))
    ).annotate({
      description: "What to return. Default: everything.",
    }),
    nutrients: Schema.optional(Schema.Boolean).annotate({
      description:
        "Add protein, carbs, fat and the other nutrients to food and days. Default false: only energy.",
    }),
  }),
  success: Timeline,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Get timeline")
  .annotateMerge(ReadAnnotations);

const AttributeDefinitionInput = Schema.Struct({
  name: InputText.annotate({
    description: "A short name, such as Type. At most 40 characters.",
  }),
  kind: AttributeKind.annotate({
    description:
      "choice: exactly one of a few options. yes-no: true or false, such as Caffeinated. number: a value, such as a consistency from 1 to 7.",
  }),
  options: Schema.optional(Schema.Array(InputText)).annotate({
    description:
      "For a choice, all of its options in the order the app shows them. They exclude each other.",
  }),
  unit: Schema.optional(InputText).annotate({
    description: "Only for a number: a short unit, such as g.",
  }),
  minimum: Schema.optional(Schema.Number).annotate({
    description: "Only for a number: the lowest value.",
  }),
  maximum: Schema.optional(Schema.Number).annotate({
    description: "Only for a number: the highest value.",
  }),
});

export const CreateTracker = Tool.make("create_tracker", {
  description:
    "Add a tracker for something the owner wants to record that no tracker in list_trackers covers. First propose the name, kind and unit to the owner and create it only after they agree; never create a second tracker for something an existing one covers, such as Espresso next to Coffee. Pick kind from what an entry holds: count for things that happen or add up (with a unit such as cups, km or min when there is an amount), score for a rating from 1 to 5, note for text such as decisions, sickness or travel. Details of one thing are attributes of its tracker, not trackers of their own: Coffee with the choice Type (espresso, americano), not two trackers. Options that exclude each other belong in one choice; things that can be true together are separate attributes or trackers, such as Travel and Sick.",
  parameters: Schema.Struct({
    name: InputText.annotate({
      description: "A short name, such as Stretching. At most 40 characters.",
    }),
    emoji: InputText.annotate({
      description: "Exactly one emoji that the app shows next to the name.",
    }),
    kind: TrackerKindView,
    unit: Schema.optional(InputText).annotate({
      description:
        "Only for a count with an amount: a short unit such as cups, km or min. Use min for durations; the app shows minutes as 1h 40.",
    }),
    attributes: Schema.optional(
      Schema.Array(AttributeDefinitionInput)
    ).annotate({
      description:
        "The details its entries can carry. set_tracker_attribute adds one later too.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedTracker,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Create tracker")
  .annotateMerge(AddingAnnotations);

export const LogTracker = Tool.make("log_tracker", {
  description:
    "Record an entry on one of the owner's trackers (list_trackers), on any day: today, an earlier day, or a future day up to a year ahead when the owner plans something, such as a trip or a training. What to send depends on the tracker's kind: a count takes an optional amount, a score takes score, a note takes note. A note can cover several days: send ongoing when the period has not ended (Got a cold), or endDate when it has. Any entry can carry a short note with the owner's words, values for the tracker's attributes, and a time. A tracker's periods never overlap: when one is already going on, edit it instead. Several things in one message, such as two coffees and a stretch, are separate calls, one per tracker.",
  parameters: Schema.Struct({
    tracker: TrackerInput,
    date: Schema.optional(DateInput),
    time: TimeInput,
    amount: EntryAmount,
    score: EntryScore,
    note: Schema.optional(EntryNoteInput),
    attributes: AttributeInputs,
    endDate: Schema.optional(EndDateInput),
    ongoing: Schema.optional(Schema.Boolean).annotate({
      description:
        "Only for a note: true when the period goes on, such as being sick right now. End it later with end_tracker_period.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedTrackerEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Log tracker")
  .annotateMerge(AddingAnnotations);

export const EndTrackerPeriod = Tool.make("end_tracker_period", {
  description:
    "End a period that is still going on, such as being sick, when the owner says it is over. list_trackers shows the ongoing periods.",
  parameters: Schema.Struct({
    tracker: TrackerInput,
    endDate: Schema.optional(DateInput).annotate({
      description:
        "The last day of the period: YYYY-MM-DD, today or yesterday. Default today. When the owner says they are fine since this morning, the period ended yesterday. A future day sets when a period will end, such as the last day of a trip.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedTrackerEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "End tracker period")
  .annotateMerge(ChangingAnnotations);

export const EditTrackerEntry = Tool.make("edit_tracker_entry", {
  description:
    "Correct any tracker entry (get_timeline and get_day give its entryId): its amount, score, note, time, attributes or end day. Leave out what stays the same; attributes you do not name keep their values.",
  parameters: Schema.Struct({
    entryId: InputText,
    amount: EntryAmount,
    score: EntryScore,
    note: Schema.optional(Schema.NullOr(EntryNoteInput)).annotate({
      description: "The new note. null removes the note.",
    }),
    time: NewTimeInput,
    attributes: AttributeInputs,
    endDate: Schema.optional(Schema.NullOr(EndDateInput)).annotate({
      description:
        "Only for a note: the new last day of the period. null makes it a single day.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedTrackerEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Edit tracker entry")
  .annotateMerge(ChangingAnnotations);

export const DeleteTrackerEntry = Tool.make("delete_tracker_entry", {
  description: "Delete a tracker entry. Undo brings it back.",
  parameters: Schema.Struct({
    entryId: InputText,
    idempotencyKey: IdempotencyKey,
  }),
  success: LoggedTrackerEntry,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Delete tracker entry")
  .annotateMerge(ChangingAnnotations);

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
    "Change a food entry (get_day and get_timeline give its entryId): its amount, a one-off's description and values, or when it was eaten. Give only what changes.",
  parameters: Schema.Struct({
    entryId: InputText,
    time: NewTimeInput,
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
  description: "Delete a food entry. Undo brings it back.",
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
    "Reverse a change to the diary, made by an agent or by the owner in the app. With activityId, it reverses that activity; when the activity is itself an undo, that redoes the write it had undone. Without activityId, it reverses this connection's latest write that is not an undo and that was not undone yet, so calling it again steps back one more write; it never redoes. To redo, call undo with the activityId of the undo, which every undo answer gives. It refuses, with the reason, when later writes changed the same data.",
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

export const SetDayStatus = Tool.make("set_day_status", {
  description:
    "Say how to read a day's food log. eating: the food is logged and counts in averages, which is how every day starts. fasting: the owner ate nothing on purpose that day; it takes no food entries and counts as 0 kcal in the maintenance estimate. not-recorded: the log is missing or only part of the day, so the day keeps its food but stays out of averages. Mark a day not-recorded when the owner says they did not log everything. Never decide a status from missing entries: ask.",
  parameters: Schema.Struct({
    date: Schema.optional(DateInput),
    status: DailyLogMode,
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedDayStatus,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Set day status")
  .annotateMerge(ChangingAnnotations);

export const RemoveDay = Tool.make("remove_day", {
  description:
    "Remove a day from the food diary, with its plan and status, as if it was never opened. Only for a day without food entries. Weight and tracker entries of the day stay.",
  parameters: Schema.Struct({
    date: DateInput,
    idempotencyKey: IdempotencyKey,
  }),
  success: RemovedDay,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Remove day")
  .annotateMerge(ChangingAnnotations);

export const DeleteWeight = Tool.make("delete_weight", {
  description: "Delete the weight of a day. Undo brings it back.",
  parameters: Schema.Struct({
    date: DateInput,
    idempotencyKey: IdempotencyKey,
  }),
  success: DeletedWeight,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Delete weight")
  .annotateMerge(ChangingAnnotations);

const OptionalNutrient = Schema.NullOr(Schema.Number).annotate({
  description: "null means unknown.",
});

const FoodIdInput = InputText.annotate({
  description: "A foodId from search_foods.",
});

export const GetFood = Tool.make("get_food", {
  description:
    "One catalog food in full: its values, portions and prices with their ids, and how many diary entries use it. Read it before you edit a food.",
  parameters: Schema.Struct({ foodId: FoodIdInput }),
  success: FoodView,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Get food")
  .annotateMerge(ReadAnnotations);

export const EditFood = Tool.make("edit_food", {
  description:
    "Correct a catalog food: its name, brand, values, or how much a volume of it weighs. Leave out what stays the same. Values refer to the amount get_food gives as per. This rewrites every past entry of the food, so use it to correct a mistake; when the product itself changed, create a new food instead.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    name: Schema.optional(InputText),
    brand: Schema.optional(Schema.NullOr(InputText)).annotate({
      description: "null removes the brand.",
    }),
    energyKcal: Schema.optional(Schema.Number),
    proteinGrams: Schema.optional(Schema.Number),
    carbsGrams: Schema.optional(Schema.Number),
    fatGrams: Schema.optional(Schema.Number),
    fiberGrams: Schema.optional(OptionalNutrient),
    sugarGrams: Schema.optional(OptionalNutrient),
    saturatedFatGrams: Schema.optional(OptionalNutrient),
    saltGrams: Schema.optional(OptionalNutrient),
    gramsPer100Ml: Schema.optional(Schema.NullOr(Schema.Number)).annotate({
      description:
        "How many grams 100 ml of it weigh, so it can be logged in both. null removes it.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Edit food")
  .annotateMerge(ChangingAnnotations);

export const DeleteFood = Tool.make("delete_food", {
  description:
    "Delete a catalog food that no diary entry uses. Undo brings it back.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    idempotencyKey: IdempotencyKey,
  }),
  success: DeletedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Delete food")
  .annotateMerge(ChangingAnnotations);

const FoodPortionInput = InputText.annotate({
  description: "A portion of the food, by its name or portionId.",
});

export const SetFoodPortion = Tool.make("set_food_portion", {
  description:
    "Add a named portion to a food, such as Slice of 30 g, or change one. To change a portion, name it in portion. Changing a portion's size rewrites every past entry that used it.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    portion: Schema.optional(FoodPortionInput).annotate({
      description:
        "The portion to change, by its name or portionId. Omit to add a new one.",
    }),
    name: Schema.optional(InputText).annotate({
      description: "The portion's name. Required for a new one.",
    }),
    amount: Schema.optional(Amount).annotate({
      description: "The size of one portion. Required for a new one.",
    }),
    unit: Schema.optional(MeasurementUnit).annotate({
      description: "The unit of amount. Default g for a new portion.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Set food portion")
  .annotateMerge(ChangingAnnotations);

export const RemoveFoodPortion = Tool.make("remove_food_portion", {
  description: "Remove a portion that no diary entry uses from a food.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    portion: FoodPortionInput,
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Remove food portion")
  .annotateMerge(ChangingAnnotations);

export const SetFoodPrice = Tool.make("set_food_price", {
  description:
    "Add a price to a food, such as 3.20 EUR for 500 g, or change one. The current price is the one the app uses for costs; a new price becomes the current one unless current is false.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    priceId: Schema.optional(InputText).annotate({
      description: "The price to change, from get_food. Omit to add one.",
    }),
    price: Schema.optional(Amount).annotate({
      description: "In whole currency units, such as 3.20. Required to add.",
    }),
    currency: Schema.optional(CurrencyCode).annotate({
      description: "Required to add.",
    }),
    amount: Schema.optional(Amount).annotate({
      description: "How much food the price is for. Required to add.",
    }),
    unit: Schema.optional(MeasurementUnit).annotate({
      description: "The unit of amount. Default g.",
    }),
    current: Schema.optional(Schema.Boolean),
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Set food price")
  .annotateMerge(ChangingAnnotations);

export const RemoveFoodPrice = Tool.make("remove_food_price", {
  description: "Remove a price from a food.",
  parameters: Schema.Struct({
    foodId: FoodIdInput,
    priceId: InputText.annotate({ description: "A priceId from get_food." }),
    idempotencyKey: IdempotencyKey,
  }),
  success: ChangedFood,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Remove food price")
  .annotateMerge(ChangingAnnotations);

export const EditTracker = Tool.make("edit_tracker", {
  description:
    "Change a tracker's name, emoji, unit, tap amount or place in the list, or archive it. An archived tracker keeps its entries and leaves the app's lists. A tracker's kind never changes. Its attributes have their own tools.",
  parameters: Schema.Struct({
    tracker: TrackerInput.annotate({
      description:
        "The tracker by its name. An archived one is found by its name too.",
    }),
    name: Schema.optional(InputText),
    emoji: Schema.optional(InputText),
    unit: Schema.optional(Schema.NullOr(InputText)).annotate({
      description:
        "Only for a count. It changes how every entry reads, not the amounts. null removes it.",
    }),
    tapAmount: Schema.optional(Schema.NullOr(Schema.Number)).annotate({
      description:
        "Only for a count: the amount one tap in the app records, such as 0.25 for a glass of water in L. null goes back to 1.",
    }),
    position: Schema.optional(Schema.Number).annotate({
      description: "Its place in the app's list, 0 for the first.",
    }),
    archived: Schema.optional(Schema.Boolean).annotate({
      description: "true archives the tracker, false brings it back.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedTracker,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Edit tracker")
  .annotateMerge(ChangingAnnotations);

export const SetTrackerAttribute = Tool.make("set_tracker_attribute", {
  description:
    "Add an attribute to a tracker, or change one it has. An attribute is a structured detail its entries can carry: one option of a choice, yes or no, or a number. Look at list_trackers first and extend what is there, such as a new option of an existing choice, instead of adding something close to it. Propose it to the owner before you add it. For a choice, send all of its options: one you leave out is removed from the list, but entries that used it keep it. The kind of an attribute never changes.",
  parameters: Schema.Struct({
    tracker: TrackerInput,
    ...AttributeDefinitionInput.fields,
    kind: Schema.optional(AttributeKind).annotate({
      description:
        "Required for a new attribute. choice: exactly one of a few options. yes-no: true or false, such as Caffeinated. number: a value, such as a consistency from 1 to 7.",
    }),
    newName: Schema.optional(InputText).annotate({
      description: "Renames an attribute, in every entry too.",
    }),
    renameOptions: Schema.optional(
      Schema.Array(Schema.Struct({ from: InputText, to: InputText }))
    ).annotate({
      description:
        "Renames options of a choice, in every entry too. Use it instead of leaving out the old name.",
    }),
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedTracker,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Set tracker attribute")
  .annotateMerge(ChangingAnnotations);

export const RemoveTrackerAttribute = Tool.make("remove_tracker_attribute", {
  description:
    "Remove an attribute from a tracker. New entries can no longer use it; entries that have a value keep it.",
  parameters: Schema.Struct({
    tracker: TrackerInput,
    name: InputText,
    idempotencyKey: IdempotencyKey,
  }),
  success: SavedTracker,
  failure: ToolRefused,
  dependencies: [CurrentCaller],
})
  .annotate(Tool.Title, "Remove tracker attribute")
  .annotateMerge(ChangingAnnotations);

export const ReadTools = Toolkit.make(
  SearchFoods,
  GetFood,
  GetDay,
  GetPeriodSummary,
  ListRepeatableMeals,
  RecentActivity,
  ListPlans,
  ListTrackers,
  GetTimeline
);

export const WriteTools = Toolkit.make(
  LogMeal,
  RepeatMeal,
  SetDayStatus,
  RemoveDay,
  LogWeight,
  DeleteWeight,
  CreateTracker,
  EditTracker,
  SetTrackerAttribute,
  RemoveTrackerAttribute,
  LogTracker,
  EndTrackerPeriod,
  EditTrackerEntry,
  DeleteTrackerEntry,
  CreateFood,
  EditFood,
  DeleteFood,
  SetFoodPortion,
  RemoveFoodPortion,
  SetFoodPrice,
  RemoveFoodPrice,
  EditEntry,
  DeleteEntry,
  CreatePlan,
  EditPlan,
  SetDayPlan,
  UndoWrite
);

export const WriteToolNames: readonly string[] = Object.keys(WriteTools.tools);
