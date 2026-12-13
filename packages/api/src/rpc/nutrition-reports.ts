import {
  CatalogMealEntry,
  CurrencyCode,
  DailyLog,
  DateKey,
  EntryNutrients,
  Food,
  MealEntry,
  NutrientTargetSemantics,
  OneOffMealEntry,
  Plan,
} from "@mai/nutrition/domain";
import { NutrientNames } from "@mai/nutrition/reporting";
import {
  InvalidNutritionReportRange,
  NoNutritionReportPlans,
  NutritionReportsInputSchemas,
} from "@mai/nutrition/services/nutrition-reports";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  NutritionStoreErrorWire,
  SchemaErrorWire,
  dataClass,
  emptyDataClass,
} from "../wire.ts";

export const InvalidNutritionReportRangeWire = dataClass({
  schema: Schema.TaggedStruct("InvalidNutritionReportRange", {
    endDateKey: DateKey,
    startDateKey: DateKey,
  }),
  self: InvalidNutritionReportRange,
});

export const NoNutritionReportPlansWire = emptyDataClass({
  tag: "NoNutritionReportPlans",
  self: NoNutritionReportPlans,
});

const NutrientValues = Schema.Struct({
  energyKcal: Schema.Number,
  proteinGrams: Schema.Number,
  carbsGrams: Schema.Number,
  fatGrams: Schema.Number,
  fiberGrams: Schema.Number,
  sugarGrams: Schema.Number,
  saturatedFatGrams: Schema.Number,
  saltGrams: Schema.Number,
});

const OptionalNutrientValues = Schema.Struct({
  energyKcal: Schema.optional(Schema.Number),
  proteinGrams: Schema.optional(Schema.Number),
  carbsGrams: Schema.optional(Schema.Number),
  fatGrams: Schema.optional(Schema.Number),
  fiberGrams: Schema.optional(Schema.Number),
  sugarGrams: Schema.optional(Schema.Number),
  saturatedFatGrams: Schema.optional(Schema.Number),
  saltGrams: Schema.optional(Schema.Number),
});

const EntryCost = Schema.Struct({
  costMinor: Schema.Number,
  currency: CurrencyCode,
});

const EntriesCostTotals = Schema.Struct({
  costMinorByCurrency: Schema.Struct({
    EUR: Schema.Number,
    JPY: Schema.Number,
    NZD: Schema.Number,
    USD: Schema.Number,
  }),
  entriesCount: Schema.Number,
  resolvedEntriesCount: Schema.Number,
});

const MealEntriesNutrientTotals = Schema.Struct({
  coverage: NutrientValues,
  entriesCount: Schema.Number,
  totals: NutrientValues,
  recorded: NutrientValues,
  estimated: NutrientValues,
  estimatedCoverage: NutrientValues,
  missing: NutrientValues,
});

const OptionalNumber = Schema.UndefinedOr(Schema.Number);

const NutrientTargetStatus = Schema.Struct({
  amount: Schema.Number,
  lowerBound: OptionalNumber,
  nutrientName: Schema.Literals(NutrientNames),
  semantics: NutrientTargetSemantics,
  upperBound: OptionalNumber,
  deltaFromTarget: Schema.Number,
  percentOfTarget: Schema.NullOr(Schema.Number),
  status: Schema.Literals(["above", "below", "inside"]),
  value: Schema.Number,
});

const NutritionReportEntry = Schema.Union([
  Schema.Struct({
    cost: Schema.NullOr(EntryCost),
    food: Food,
    mealEntry: CatalogMealEntry,
    nutrients: Schema.Struct(EntryNutrients.fields),
  }),
  Schema.Struct({
    mealEntry: OneOffMealEntry,
    food: Schema.Null,
    cost: Schema.Null,
    nutrients: OptionalNutrientValues,
  }),
]);

const NutritionReportDay = Schema.Struct({
  costTotals: EntriesCostTotals,
  coverage: NutrientValues,
  nutrition: MealEntriesNutrientTotals,
  dailyLog: DailyLog,
  dateKey: DateKey,
  entries: Schema.mutable(Schema.Array(NutritionReportEntry)),
  isInsideExpectedPlanRange: Schema.Boolean,
  mealEntries: Schema.Union([
    Schema.mutable(Schema.Tuple([])),
    Schema.mutable(Schema.NonEmptyArray(MealEntry)),
  ]),
  plan: Plan,
  targetStatuses: Schema.mutable(Schema.Array(NutrientTargetStatus)),
  totals: NutrientValues,
});

export const NutritionReportRange = Schema.Struct({
  activePlan: Plan,
  days: Schema.mutable(Schema.Array(NutritionReportDay)),
  endDateKey: DateKey,
  startDateKey: DateKey,
});

export const NutritionReportsRpcs = RpcGroup.make(
  Rpc.make("NutritionReports.getRange", {
    payload: Schema.toEncoded(NutritionReportsInputSchemas.getRange),
    success: NutritionReportRange,
    error: Schema.Union([
      InvalidNutritionReportRangeWire,
      NoNutritionReportPlansWire,
      NutritionStoreErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "read")
);
