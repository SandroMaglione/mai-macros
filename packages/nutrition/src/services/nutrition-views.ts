import { Array, Context, Effect, Layer, Schema } from "effect";

import { shiftDateKey } from "../date-key-arithmetic.ts";
import { DateKey, mealEntryFoodIds } from "../domain.ts";
import { LOOKBACK_DAYS } from "../meal-comparisons.ts";
import { DailyLogs } from "./daily-logs.ts";
import { Foods } from "./foods.ts";
import { MealEntries } from "./meal-entries.ts";
import { NutritionReports } from "./nutrition-reports.ts";

const _DayViewInput = Schema.Struct({ dateKey: DateKey });

export type DayViewInput = typeof _DayViewInput.Encoded;

export class NutritionViews extends Context.Service<NutritionViews>()(
  "NutritionViews",
  {
    make: Effect.gen(function* () {
      const dailyLogs = yield* DailyLogs;
      const foods = yield* Foods;
      const mealEntries = yield* MealEntries;
      const reports = yield* NutritionReports;

      return {
        day: Effect.fn("NutritionViews.day")(function* ({
          input,
        }: {
          readonly input: DayViewInput;
        }) {
          const { dateKey } = yield* Schema.decodeEffect(_DayViewInput)(input);
          const comparisonRange = yield* Effect.all({
            startDateKey: shiftDateKey({ dateKey, days: -LOOKBACK_DAYS }),
            endDateKey: shiftDateKey({ dateKey, days: -1 }),
          }).pipe(Effect.orDie);
          const { day, comparisonReport } = yield* Effect.all(
            {
              day: dailyLogs.open({ input: { dateKey } }),
              comparisonReport: reports.getRange({ input: comparisonRange }),
            },
            { concurrency: "unbounded" }
          );
          const { dayEntries, repeats } = yield* Effect.all(
            {
              dayEntries:
                day._tag === "OpenedDay"
                  ? mealEntries.listForDay({ input: { dateKey } })
                  : Effect.succeed([]),
              repeats: mealEntries.listRepeatSuggestions({
                input: { dateKey, planId: day.selectedPlan.id },
              }),
            },
            { concurrency: "unbounded" }
          );
          const dayFoods = yield* foods.getMany({
            input: {
              foodIds: Array.dedupe(
                mealEntryFoodIds([
                  ...dayEntries,
                  ...repeats.flatMap((suggestion) => [
                    ...(suggestion.previous?.entries ?? []),
                    ...(suggestion.usual?.entries ?? []),
                  ]),
                ])
              ),
            },
          });

          return {
            comparisonReport,
            day,
            foods: dayFoods,
            mealEntries: dayEntries,
            repeats,
          };
        }),

        mealLogging: Effect.fn("NutritionViews.mealLogging")(function* ({
          input,
        }: {
          readonly input: DayViewInput;
        }) {
          const { dateKey } = yield* Schema.decodeEffect(_DayViewInput)(input);
          const day = yield* dailyLogs.open({ input: { dateKey } });

          return yield* Effect.all(
            {
              day: Effect.succeed(day),
              foods: foods.list(),
              foodUsage: mealEntries.listFoodUsage(),
              repeats: mealEntries.listRepeatSuggestions({
                input: { dateKey, planId: day.selectedPlan.id },
              }),
            },
            { concurrency: "unbounded" }
          );
        }),
      };
    }),
  }
) {
  static readonly layer = Layer.effect(this)(this.make);
}

export const NutritionViewsInputSchemas = {
  day: _DayViewInput,
  mealLogging: _DayViewInput,
};
