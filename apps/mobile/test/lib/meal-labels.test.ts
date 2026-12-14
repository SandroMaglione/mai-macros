import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { mealEntryLines } from "@/lib/meal-labels";

import {
  breakfastMealId,
  makeCatalogMealEntry,
  makeFood,
  makeOneOffMealEntry,
  pastDateKey,
} from "../machines/meal-entry-machine-fixtures.ts";

describe("mealEntryLines", () => {
  it.effect(
    "lists every eaten food by calories, highest first and then in logging order, with its share of the meal",
    () =>
      Effect.gen(function* () {
        const foods = yield* Effect.all([
          makeFood({
            id: "11111111-1111-4111-8111-111111111111",
            name: "Oats",
          }),
          makeFood({
            id: "22222222-2222-4222-8222-222222222222",
            name: "Milk",
          }),
          makeFood({
            id: "33333333-3333-4333-8333-333333333333",
            name: "Honey",
          }),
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
          mealEntryLines({ foods, mealEntries: [oneOff, ...catalogEntries] })
        ).toEqual([
          { energy: "650", id: oneOff.id, name: "Cake", share: 650 / 1130 },
          {
            energy: "120",
            id: catalogEntries[0]?.id,
            name: "Oats",
            share: 120 / 1130,
          },
          {
            energy: "120",
            id: catalogEntries[1]?.id,
            name: "Milk",
            share: 120 / 1130,
          },
          {
            energy: "120",
            id: catalogEntries[2]?.id,
            name: "Oats",
            share: 120 / 1130,
          },
          {
            energy: "120",
            id: catalogEntries[3]?.id,
            name: "Honey",
            share: 120 / 1130,
          },
        ]);
        expect(
          mealEntryLines({ foods: [], mealEntries: catalogEntries.slice(0, 1) })
        ).toEqual([
          {
            energy: "—",
            id: catalogEntries[0]?.id,
            name: "Unknown food",
            share: 0,
          },
        ]);
        expect(mealEntryLines({ foods, mealEntries: [] })).toEqual([]);
      })
  );
});
