import { Food, MealEntry } from "@mai/nutrition/domain";
import { MealRepeatSuggestion } from "@mai/nutrition/meal-repeats";
import { NutritionViewsInputSchemas } from "@mai/nutrition/services/nutrition-views";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import { NutritionStoreErrorWire, SchemaErrorWire } from "../wire.ts";
import {
  NoMealPlansWire,
  OpenedDayWire,
  UnrecordedDayWire,
} from "./daily-logs.ts";
import { FoodNotFoundWire } from "./foods.ts";
import { MealFoodUsage } from "./meal-entries.ts";
import {
  InvalidNutritionReportRangeWire,
  NoNutritionReportPlansWire,
  NutritionReportRange,
} from "./nutrition-reports.ts";

const DayWire = Schema.Union([OpenedDayWire, UnrecordedDayWire]);

export const NutritionViewsRpcs = RpcGroup.make(
  Rpc.make("NutritionViews.day", {
    payload: Schema.toEncoded(NutritionViewsInputSchemas.day),
    success: Schema.Struct({
      comparisonReport: NutritionReportRange,
      day: DayWire,
      foods: Schema.mutable(Schema.Array(Food)),
      mealEntries: Schema.mutable(Schema.Array(MealEntry)),
      repeats: Schema.mutable(Schema.Array(MealRepeatSuggestion)),
    }),
    error: Schema.Union([
      FoodNotFoundWire,
      InvalidNutritionReportRangeWire,
      NoMealPlansWire,
      NoNutritionReportPlansWire,
      NutritionStoreErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("NutritionViews.mealLogging", {
    payload: Schema.toEncoded(NutritionViewsInputSchemas.mealLogging),
    success: Schema.Struct({
      day: DayWire,
      foods: Schema.Array(Food),
      foodUsage: Schema.mutable(Schema.Array(MealFoodUsage)),
      repeats: Schema.mutable(Schema.Array(MealRepeatSuggestion)),
    }),
    error: Schema.Union([
      NoMealPlansWire,
      NutritionStoreErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "read")
);
