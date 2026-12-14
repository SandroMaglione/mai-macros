import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { mealFoodNamesLabel } from "@/lib/meal-labels";

import {
  breakfastMealId,
  makeCatalogMealEntry,
  makeFood,
  makeOneOffMealEntry,
  pastDateKey,
} from "../machines/meal-entry-machine-fixtures.ts";

describe("mealFoodNamesLabel", () => {
  it.effect("lists each eaten food once and counts the rest", () =>
    Effect.gen(function* () {
      const foods = yield* Effect.all([
        makeFood({ id: "11111111-1111-4111-8111-111111111111", name: "Oats" }),
        makeFood({ id: "22222222-2222-4222-8222-222222222222", name: "Milk" }),
        makeFood({ id: "33333333-3333-4333-8333-333333333333", name: "Honey" }),
      ]);
      const catalogEntries = yield* Effect.all(
        [foods[0], foods[1], foods[0], foods[2]].map((food, index) =>
          makeCatalogMealEntry({
            dateKey: pastDateKey,
            foodId: food.id,
            id: `4444444${index}-4444-4444-8444-444444444444`,
            mealId: breakfastMealId,
          })
        )
      );
      const oneOff = yield* makeOneOffMealEntry({
        amountDescription: "1 slice",
        dateKey: pastDateKey,
        id: "55555555-5555-4555-8555-555555555555",
        mealId: breakfastMealId,
        name: "Cake",
      });

      expect(
        mealFoodNamesLabel({ foods, mealEntries: catalogEntries.slice(0, 2) })
      ).toBe("Oats, Milk");
      expect(
        mealFoodNamesLabel({ foods, mealEntries: [...catalogEntries, oneOff] })
      ).toBe("Oats, Milk, Honey +1");
      expect(
        mealFoodNamesLabel({
          foods: [],
          mealEntries: catalogEntries.slice(0, 1),
        })
      ).toBe("Unknown food");
      expect(mealFoodNamesLabel({ foods, mealEntries: [] })).toBeNull();
    })
  );
});
