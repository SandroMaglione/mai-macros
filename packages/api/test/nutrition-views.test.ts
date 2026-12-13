import { describe, expect, it } from "@effect/vitest";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import { Effect, Ref } from "effect";

import { ReadCache } from "../src/client/read-cache.ts";
import { Revision } from "../src/http/api.ts";
import { FetchCount, InProcessCachedRemoteLayer } from "./in-process.ts";

const dateKey = "2026-06-20";

describe("remote NutritionViews", () => {
  it.live("returns the day and the meal form in one request each", () =>
    Effect.gen(function* () {
      const mealPlans = yield* MealPlans;
      const foods = yield* Foods;
      const dailyLogs = yield* DailyLogs;
      const mealEntries = yield* MealEntries;
      const views = yield* NutritionViews;
      const fetches = yield* FetchCount;
      const cache = yield* ReadCache;

      const created = yield* mealPlans.create({
        input: {
          name: "Training",
          meals: [{ name: "Breakfast" }],
          proteinTargetGrams: "150",
          carbsTargetGrams: "250",
          fatTargetGrams: "70",
        },
      });
      yield* mealPlans.setActive({ input: { planId: created.plan.id } });
      const oats = yield* foods.create({
        input: {
          name: "Oats",
          energyKcal: "389",
          proteinGrams: "17",
          carbsGrams: "66",
          fatGrams: "7",
        },
      });
      yield* dailyLogs.openOrCreate({ input: { dateKey } });
      const meal = yield* Effect.fromNullishOr(created.plan.meals[0]);
      yield* mealEntries.create({
        input: {
          dateKey,
          mealId: meal.id,
          foodId: oats.food.id,
          quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
        },
      });

      yield* cache.observeRevision(Revision.make(7));
      const before = yield* Ref.get(fetches);
      const day = yield* views.day({ input: { dateKey } });
      expect((yield* Ref.get(fetches)) - before).toBe(1);
      expect(day.day._tag).toBe("OpenedDay");
      expect(day.mealEntries.map((entry) => entry.foodId)).toEqual([
        oats.food.id,
      ]);
      expect(day.foods.map((food) => food.id)).toEqual([oats.food.id]);
      expect(day.comparisonReport.endDateKey).toBe("2026-06-19");

      const again = yield* views.day({ input: { dateKey } });
      expect((yield* Ref.get(fetches)) - before).toBe(1);
      expect(again.mealEntries.length).toBe(1);

      const form = yield* views.mealLogging({ input: { dateKey } });
      expect((yield* Ref.get(fetches)) - before).toBe(2);
      expect(form.foods.map((food) => food.name)).toContain("Oats");
      expect(form.foodUsage.map((usage) => usage.foodId)).toEqual([
        oats.food.id,
      ]);
    }).pipe(Effect.provide(InProcessCachedRemoteLayer))
  );
});
