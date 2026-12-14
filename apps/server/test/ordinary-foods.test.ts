import { describe, expect, it } from "@effect/vitest";
import { RevisionState } from "@mai/api/http/api";
import { Reporting } from "@mai/nutrition";
import { Foods } from "@mai/nutrition/services/foods";
import { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import { Effect, Schema } from "effect";

import {
  TestServer,
  devLogin,
  gitHubAs,
  remoteServicesFor,
  responseBody,
} from "./harness.ts";

const _serverLayer = () =>
  TestServer.layer({ stage: "test", devLogin: true, gitHub: gitHubAs(4242) });

const planId = "11111111-1111-4111-8111-111111111111";
const dateKey = "2026-09-06";
const usedCorrectedId = "2d36c622-32a2-4378-9c6a-1b3b586ad2e9";
const usedId = "19b02c22-7151-4f6f-a0e0-6bc1f407fb50";
const unusedId = "5dff771d-f926-42d9-95b7-c573d8ce776c";
const importedId = "66666666-6666-4666-8666-666666666666";
const ownId = "77777777-7777-4777-8777-777777777777";

const _food = (fields: Record<string, unknown>) => ({
  nutritionReference: { amount: 100, unit: "g" },
  portions: [],
  prices: [],
  createdAt: 1,
  updatedAt: 1,
  ...fields,
});

const _entry = ({
  id,
  foodId,
  grams,
}: {
  readonly id: string;
  readonly foodId: string;
  readonly grams: number;
}) => ({
  id,
  kind: "catalog",
  dateKey,
  mealId: "lunch",
  foodId,
  quantity: { _tag: "MeasuredFoodQuantity", amount: grams, unit: "g" },
  quantityAccuracy: "measured",
  nutritionMultiplier: grams / 100,
  createdAt: 2,
  updatedAt: 2,
});

const stores = {
  activeMealPlanSelections: [{ id: "active-meal-plan", planId, updatedAt: 1 }],
  bodyWeightEntries: [],
  dailyLogs: [
    {
      dateKey,
      planId,
      mode: "eating",
      waterServings: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  foods: [
    _food({
      id: usedCorrectedId,
      name: "olive oil",
      category: "oil-fat",
      origin: "app-default",
      nutritionCorrections: { energyKcal: 900, fiberGrams: 0 },
      energyKcal: 884,
      proteinGrams: 0,
      carbsGrams: 0,
      fatGrams: 100,
    }),
    _food({
      id: usedId,
      name: "apple",
      origin: "app-default",
      energyKcal: 52,
      proteinGrams: 0.26,
      carbsGrams: 13.81,
      fatGrams: 0.17,
      fiberGrams: 2.4,
    }),
    _food({
      id: unusedId,
      name: "banana",
      origin: "app-default",
      nutritionCorrections: { energyKcal: 1 },
      energyKcal: 89,
      proteinGrams: 1.09,
      carbsGrams: 22.84,
      fatGrams: 0.33,
      prices: [
        {
          id: "88888888-8888-4888-8888-888888888888",
          priceMinor: 199,
          currency: "EUR",
          referenceQuantity: { amount: 1, unit: "kg" },
          isCurrent: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }),
    _food({
      id: importedId,
      name: "Imported granola",
      origin: "import",
      energyKcal: 450,
      proteinGrams: 10,
      carbsGrams: 60,
      fatGrams: 18,
      fiberGrams: 7,
    }),
    _food({
      id: ownId,
      name: "Oats",
      origin: "user",
      energyKcal: 380,
      proteinGrams: 13,
      carbsGrams: 60,
      fatGrams: 7,
    }),
  ],
  mealEntries: [
    _entry({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      foodId: usedCorrectedId,
      grams: 10,
    }),
    _entry({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      foodId: usedId,
      grams: 150,
    }),
    _entry({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      foodId: importedId,
      grams: 50,
    }),
  ],
  plans: [
    {
      id: planId,
      name: "Existing plan",
      meals: [{ id: "lunch", name: "Lunch", position: 0, createdAt: 1 }],
      proteinTargetGrams: 100,
      carbsTargetGrams: 200,
      fatTargetGrams: 60,
      createdAt: 1,
    },
  ],
  recordableEvents: [],
  recordedEvents: [],
};
const phoneBackupJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
)({
  format: "mai.backup",
  formatVersion: 1,
  integrity: {
    counts: Object.fromEntries(
      Object.entries(stores).map(([name, rows]) => [name, rows.length])
    ),
  },
  source: { databaseName: "mai", databaseVersion: 13, exportedAt: 3 },
  stores,
});

const _dayTotals = Effect.gen(function* () {
  const views = yield* NutritionViews;
  const view = yield* views.day({ input: { dateKey } });
  return Reporting.calculateMealEntriesNutrientTotals({
    foods: view.foods,
    mealEntries: view.mealEntries,
  }).totals;
});

describe("foods without a predefined set", () => {
  it.effect("starts the server with no foods", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const foods = yield* Foods.pipe(
        Effect.flatMap((foods) => foods.list()),
        Effect.provide(remoteServicesFor(session))
      );
      expect(foods).toEqual([]);
    }).pipe(Effect.provide(_serverLayer()))
  );

  it.effect(
    "keeps only the predefined foods that meals use, as ordinary foods, with every day's numbers unchanged",
    () =>
      Effect.gen(function* () {
        const session = yield* devLogin;
        const server = yield* TestServer;
        const imported = yield* server.request({
          path: "/sync/import",
          method: "POST",
          headers: {
            authorization: `Bearer ${session}`,
            "content-type": "application/octet-stream",
          },
          body: new TextEncoder().encode(yield* phoneBackupJson),
        });
        expect(imported.status).toBe(200);
        yield* responseBody(RevisionState)(imported);

        yield* Effect.gen(function* () {
          const totals = yield* _dayTotals;
          expect(totals.energyKcal).toBeCloseTo(90 + 78 + 225, 9);
          expect(totals.proteinGrams).toBeCloseTo(0.39 + 5, 9);
          expect(totals.carbsGrams).toBeCloseTo(20.715 + 30, 9);
          expect(totals.fatGrams).toBeCloseTo(10 + 0.255 + 9, 9);
          expect(totals.fiberGrams).toBeCloseTo(0 + 3.6 + 3.5, 9);

          const foods = yield* Foods;
          const listed = yield* foods.list();
          expect(listed.map((food) => food.id).sort()).toEqual(
            [usedCorrectedId, usedId, importedId, ownId].sort()
          );
          const oliveOil = listed.find((food) => food.id === usedCorrectedId);
          expect(oliveOil?.energyKcal).toBe(900);
          expect(oliveOil?.fiberGrams).toBe(0);
          expect(oliveOil).not.toHaveProperty("origin");
          expect(oliveOil).not.toHaveProperty("nutritionCorrections");

          for (const foodId of [usedCorrectedId, importedId]) {
            const food = yield* foods.get({ input: { foodId } });
            const edited = yield* foods.editFoodDetails({
              input: {
                foodId,
                name: `${food.name} (mine)`,
                energyKcal: String(food.energyKcal),
                proteinGrams: String(food.proteinGrams),
                carbsGrams: String(food.carbsGrams),
                fatGrams: String(food.fatGrams),
                ...(food.fiberGrams === undefined
                  ? {}
                  : { fiberGrams: String(food.fiberGrams) }),
              },
            });
            expect(edited.food.name).toBe(`${food.name} (mine)`);
          }
          const after = yield* _dayTotals;
          expect(after.energyKcal).toBeCloseTo(totals.energyKcal, 9);
          expect(after.fiberGrams).toBeCloseTo(totals.fiberGrams, 9);
        }).pipe(Effect.provide(remoteServicesFor(session)));
      }).pipe(Effect.provide(_serverLayer()))
  );
});
