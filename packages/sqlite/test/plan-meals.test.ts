import { Domain, Store } from "@mai/nutrition";
import { Array, Effect, Order, Schema } from "effect";
import { assert, it } from "vitest";

import { TestSqliteNutritionStoreLayer } from "./sqlite-test-layers.ts";

const planId = "22222222-2222-4222-8222-222222222222";

const _planWith = (
  meals: readonly { readonly id: string; readonly name: string }[]
) =>
  Schema.decodeEffect(Domain.Plan)({
    id: planId,
    name: "Training",
    meals: meals.map((meal, position) => ({
      ...meal,
      position,
      createdAt: 1,
    })),
    proteinTargetGrams: 150,
    carbsTargetGrams: 250,
    fatTargetGrams: 70,
    createdAt: 1,
  });

it("inserts, swaps, renames and removes a plan's meals in one save", async () => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* Store.NutritionStore;
      const plan = yield* _planWith([
        { id: "breakfast", name: "Breakfast" },
        { id: "lunch", name: "Lunch" },
        { id: "dinner", name: "Dinner" },
      ]);
      yield* store.insertPlan(plan);
      yield* store.upsertPlans([
        yield* _planWith([
          { id: "breakfast", name: "Breakfast" },
          { id: "snack", name: "Snack" },
          { id: "dinner", name: "Lunch" },
          { id: "lunch", name: "Dinner" },
        ]),
      ]);
      const inserted = yield* store.findPlanById(plan.id);
      yield* store.upsertPlans([
        yield* _planWith([
          { id: "dinner", name: "Breakfast" },
          { id: "breakfast", name: "Supper" },
        ]),
      ]);
      const removed = yield* store.findPlanById(plan.id);
      return { inserted, removed };
    }).pipe(Effect.provide(TestSqliteNutritionStoreLayer))
  );

  const mealsOf = (plans: readonly Domain.Plan[]) =>
    Array.sort(
      plans[0]?.meals ?? [],
      Order.mapInput(Order.Number, (meal: Domain.PlanMeal) => meal.position)
    ).map((meal) => [meal.id, meal.name, meal.position]);
  assert.deepEqual(mealsOf(result.inserted), [
    ["breakfast", "Breakfast", 0],
    ["snack", "Snack", 1],
    ["dinner", "Lunch", 2],
    ["lunch", "Dinner", 3],
  ]);
  assert.deepEqual(mealsOf(result.removed), [
    ["dinner", "Breakfast", 0],
    ["breakfast", "Supper", 1],
  ]);
});
