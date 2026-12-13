import { Effect, Layer, Option, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Domain, MealEntries, MealRepeats, Store } from "../src/index.ts";
import { makeInMemoryNutritionStore } from "./in-memory-nutrition-store.ts";

const dailyPlanId = "11111111-1111-4111-8111-111111111111";
const restPlanId = "22222222-2222-4222-8222-222222222222";
const singleMealPlanId = "33333333-3333-4333-8333-333333333333";
const chickenId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const riceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const oilId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const yogurtId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const portionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

const dailyPlanInput: typeof Domain.Plan.Encoded = {
  carbsTargetGrams: 300,
  createdAt: 0,
  fatTargetGrams: 80,
  id: dailyPlanId,
  meals: [
    { createdAt: 0, id: "daily:breakfast", name: "Breakfast", position: 0 },
    { createdAt: 0, id: "daily:lunch", name: "Lunch", position: 1 },
    { createdAt: 0, id: "daily:dinner", name: "Dinner", position: 2 },
  ],
  name: "Daily",
  proteinTargetGrams: 160,
};

const restPlanInput: typeof Domain.Plan.Encoded = {
  carbsTargetGrams: 200,
  createdAt: 0,
  fatTargetGrams: 70,
  id: restPlanId,
  meals: [
    { createdAt: 0, id: "rest:evening", name: " dinner ", position: 5 },
    { createdAt: 0, id: "rest:morning", name: "Morning", position: 1 },
    { createdAt: 0, id: "rest:midday", name: "Midday", position: 3 },
  ],
  name: "Rest",
  proteinTargetGrams: 140,
};

const singleMealPlanInput: typeof Domain.Plan.Encoded = {
  carbsTargetGrams: 200,
  createdAt: 0,
  fatTargetGrams: 70,
  id: singleMealPlanId,
  meals: [{ createdAt: 0, id: "single:all", name: "All day", position: 0 }],
  name: "One meal",
  proteinTargetGrams: 140,
};

const emptyStores: Store.NutritionStores = {
  activeMealPlanSelections: [],
  bodyWeightEntries: [],
  dailyLogs: [],
  foods: [],
  mealEntries: [],
  plans: [],
};

let entryCounter = 0;

const _entry = ({
  accuracy,
  amount,
  dateKey,
  foodId,
  mealId,
}: {
  readonly accuracy: Domain.QuantityAccuracy;
  readonly amount: number;
  readonly dateKey: string;
  readonly foodId: string;
  readonly mealId: string;
}) => {
  entryCounter += 1;

  return Schema.decodeEffect(Domain.CatalogMealEntry)({
    createdAt: Date.parse(`${dateKey}T12:00:00Z`) + entryCounter,
    dateKey,
    foodId,
    id: `cccccccc-cccc-4ccc-8ccc-${entryCounter.toString().padStart(12, "0")}`,
    mealId,
    nutritionMultiplier: amount / 100,
    quantity: { _tag: "MeasuredFoodQuantity", amount, unit: "g" },
    quantityAccuracy: accuracy,
    updatedAt: 0,
  });
};

const _dailyLog = ({
  dateKey,
  planId,
}: {
  readonly dateKey: string;
  readonly planId: string;
}) =>
  Schema.decodeEffect(Domain.DailyLog)({
    createdAt: 0,
    dateKey,
    planId,
    updatedAt: 0,
  });

const _plans = Effect.all({
  daily: Schema.decodeEffect(Domain.Plan)(dailyPlanInput),
  rest: Schema.decodeEffect(Domain.Plan)(restPlanInput),
  single: Schema.decodeEffect(Domain.Plan)(singleMealPlanInput),
});

const _history = Effect.gen(function* () {
  const plans = yield* _plans;
  const dailyLogs = yield* Effect.all([
    _dailyLog({ dateKey: "2026-06-09", planId: dailyPlanId }),
    _dailyLog({ dateKey: "2026-06-08", planId: singleMealPlanId }),
    _dailyLog({ dateKey: "2026-06-07", planId: restPlanId }),
    _dailyLog({ dateKey: "2026-06-06", planId: dailyPlanId }),
    _dailyLog({ dateKey: "2026-06-05", planId: dailyPlanId }),
    _dailyLog({ dateKey: "2026-06-04", planId: dailyPlanId }),
  ]);
  const mealEntries = yield* Effect.all([
    _entry({
      accuracy: "measured",
      amount: 60,
      dateKey: "2026-06-09",
      foodId: yogurtId,
      mealId: "daily:breakfast",
    }),
    _entry({
      accuracy: "measured",
      amount: 300,
      dateKey: "2026-06-08",
      foodId: chickenId,
      mealId: "single:all",
    }),
    _entry({
      accuracy: "measured",
      amount: 200,
      dateKey: "2026-06-07",
      foodId: chickenId,
      mealId: "rest:evening",
    }),
    _entry({
      accuracy: "estimated",
      amount: 80,
      dateKey: "2026-06-07",
      foodId: riceId,
      mealId: "rest:evening",
    }),
    _entry({
      accuracy: "measured",
      amount: 180,
      dateKey: "2026-06-06",
      foodId: chickenId,
      mealId: "daily:dinner",
    }),
    _entry({
      accuracy: "estimated",
      amount: 10,
      dateKey: "2026-06-06",
      foodId: oilId,
      mealId: "daily:dinner",
    }),
    _entry({
      accuracy: "measured",
      amount: 150,
      dateKey: "2026-06-05",
      foodId: chickenId,
      mealId: "daily:dinner",
    }),
    _entry({
      accuracy: "measured",
      amount: 80,
      dateKey: "2026-06-05",
      foodId: riceId,
      mealId: "daily:dinner",
    }),
    _entry({
      accuracy: "unspecified",
      amount: 125,
      dateKey: "2026-06-04",
      foodId: yogurtId,
      mealId: "daily:dinner",
    }),
  ]);

  return { dailyLogs, mealEntries, plans };
});

describe("MealRepeats.matchPlanMeal", () => {
  it("matches the same meal id within the same plan", async () => {
    const plans = await Effect.runPromise(_plans);
    const meal = MealRepeats.matchPlanMeal({
      sourcePlan: plans.daily,
      targetMealId: Domain.MealId.make("daily:lunch"),
      targetPlan: plans.daily,
    });

    assert.equal(Option.getOrNull(meal)?.id, "daily:lunch");
  });

  it("matches another plan's meal by name, ignoring case and spaces", async () => {
    const plans = await Effect.runPromise(_plans);
    const meal = MealRepeats.matchPlanMeal({
      sourcePlan: plans.rest,
      targetMealId: Domain.MealId.make("daily:dinner"),
      targetPlan: plans.daily,
    });

    assert.equal(Option.getOrNull(meal)?.id, "rest:evening");
  });

  it("falls back to the meal at the same position when no name matches", async () => {
    const plans = await Effect.runPromise(_plans);
    const meal = MealRepeats.matchPlanMeal({
      sourcePlan: plans.rest,
      targetMealId: Domain.MealId.make("daily:lunch"),
      targetPlan: plans.daily,
    });

    assert.equal(Option.getOrNull(meal)?.id, "rest:midday");
  });

  it("finds no meal when neither name nor position match", async () => {
    const plans = await Effect.runPromise(_plans);
    const meal = MealRepeats.matchPlanMeal({
      sourcePlan: plans.single,
      targetMealId: Domain.MealId.make("daily:dinner"),
      targetPlan: plans.daily,
    });

    assert.isTrue(Option.isNone(meal));
  });
});

describe("MealRepeats.buildMealRepeatSuggestion", () => {
  it("repeats the most recent earlier meal with entries and skips days without a matching meal", async () => {
    const history = await Effect.runPromise(_history);
    const suggestion = MealRepeats.buildMealRepeatSuggestion({
      sourceDays: MealRepeats.groupMealRepeatSourceDays({
        dailyLogs: history.dailyLogs,
        mealEntries: history.mealEntries,
        plans: Object.values(history.plans),
      }),
      targetMealId: Domain.MealId.make("daily:dinner"),
      targetPlan: history.plans.daily,
    });

    assert.equal(suggestion.previous?.dateKey, "2026-06-07");
    assert.equal(suggestion.previous?.mealName, " dinner ");
    assert.deepEqual(
      suggestion.previous?.entries.map((entry) =>
        entry.kind === "catalog" ? entry.foodId : entry.name
      ),
      [chickenId, riceId]
    );
  });

  it("suggests the foods eaten in the meal on most comparable days with their latest quantity", async () => {
    const history = await Effect.runPromise(_history);
    const suggestion = MealRepeats.buildMealRepeatSuggestion({
      sourceDays: MealRepeats.groupMealRepeatSourceDays({
        dailyLogs: history.dailyLogs,
        mealEntries: history.mealEntries,
        plans: Object.values(history.plans),
      }),
      targetMealId: Domain.MealId.make("daily:dinner"),
      targetPlan: history.plans.daily,
    });
    const usualEntry = suggestion.usual?.entries[0];

    assert.equal(suggestion.usual?.windowDays, 5);
    assert.equal(suggestion.usual?.matchingDays, 3);
    assert.equal(suggestion.usual?.entries.length, 1);
    assert.deepEqual(
      usualEntry?.kind === "catalog"
        ? { foodId: usualEntry.foodId, quantity: usualEntry.quantity }
        : null,
      {
        foodId: Domain.FoodId.make(chickenId),
        quantity: Domain.MeasuredFoodQuantity.make({
          amount: Domain.MeasurementAmount.make(200),
          unit: "g",
        }),
      }
    );
    assert.isFalse(suggestion.usual?.sameAsPrevious);
  });

  it("does not suggest a usual meal without enough comparable days", async () => {
    const history = await Effect.runPromise(_history);
    const suggestion = MealRepeats.buildMealRepeatSuggestion({
      sourceDays: MealRepeats.groupMealRepeatSourceDays({
        dailyLogs: history.dailyLogs,
        mealEntries: history.mealEntries.filter(
          (entry) => entry.dateKey >= "2026-06-07"
        ),
        plans: Object.values(history.plans),
      }),
      targetMealId: Domain.MealId.make("daily:dinner"),
      targetPlan: history.plans.daily,
    });

    assert.equal(suggestion.previous?.dateKey, "2026-06-07");
    assert.isNull(suggestion.usual);
  });

  it("does not suggest a usual meal when no food appears on most days", async () => {
    const history = await Effect.runPromise(_history);
    const suggestion = MealRepeats.buildMealRepeatSuggestion({
      sourceDays: MealRepeats.groupMealRepeatSourceDays({
        dailyLogs: history.dailyLogs,
        mealEntries: history.mealEntries,
        plans: Object.values(history.plans),
      }),
      targetMealId: Domain.MealId.make("daily:lunch"),
      targetPlan: history.plans.daily,
    });

    assert.isNull(suggestion.previous);
    assert.isNull(suggestion.usual);
  });

  it("marks a usual meal identical to the previous meal", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const plans = yield* _plans;
        const dateKeys = ["2026-06-03", "2026-06-02", "2026-06-01"];
        const dailyLogs = yield* Effect.forEach(dateKeys, (dateKey) =>
          _dailyLog({ dateKey, planId: dailyPlanId })
        );
        const mealEntries = yield* Effect.forEach(dateKeys, (dateKey) =>
          _entry({
            accuracy: "measured",
            amount: 250,
            dateKey,
            foodId: yogurtId,
            mealId: "daily:breakfast",
          })
        );

        return MealRepeats.buildMealRepeatSuggestion({
          sourceDays: MealRepeats.groupMealRepeatSourceDays({
            dailyLogs,
            mealEntries,
            plans: [plans.daily],
          }),
          targetMealId: Domain.MealId.make("daily:breakfast"),
          targetPlan: plans.daily,
        });
      })
    );

    assert.equal(result.usual?.matchingDays, 3);
    assert.isTrue(result.usual?.sameAsPrevious);
  });
});

describe("MealEntries repeat operations", () => {
  it("lists repeat suggestions for every meal of the target plan", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const history = yield* _history;
        const memory = makeInMemoryNutritionStore({
          stores: {
            ...emptyStores,
            dailyLogs: history.dailyLogs,
            mealEntries: history.mealEntries,
            plans: Object.values(history.plans),
          },
        });

        return yield* Effect.gen(function* () {
          const mealEntries = yield* MealEntries.MealEntries;

          return yield* mealEntries.listRepeatSuggestions({
            input: { dateKey: "2026-06-10", planId: dailyPlanId },
          });
        }).pipe(Effect.provide(_layer(memory)));
      })
    );

    assert.deepEqual(
      result.map((suggestion) => suggestion.mealId),
      ["daily:breakfast", "daily:lunch", "daily:dinner"]
    );
    assert.equal(result[0]?.previous?.dateKey, "2026-06-09");
    assert.equal(result[2]?.previous?.dateKey, "2026-06-07");
    assert.equal(result[2]?.usual?.windowDays, 5);
  });

  it("copies catalog and one-off entries into a meal of an unrecorded day in one write", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const plans = yield* _plans;
        const portionEntry = yield* Schema.decodeEffect(
          Domain.CatalogMealEntry
        )({
          createdAt: 10,
          dateKey: "2026-06-09",
          foodId: chickenId,
          id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
          mealId: "daily:dinner",
          nutritionMultiplier: 1.5,
          quantity: {
            _tag: "PortionFoodQuantity",
            count: 1,
            portionId,
            portionName: "Fillet",
            portionSize: { amount: 150, unit: "g" },
          },
          quantityAccuracy: "estimated",
          updatedAt: 10,
        });
        const oneOffEntry = yield* Schema.decodeEffect(Domain.OneOffMealEntry)({
          amountDescription: "a bowl",
          createdAt: 11,
          dateKey: "2026-06-09",
          id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2",
          kind: "one-off",
          mealId: "daily:dinner",
          name: "Salad",
          note: "",
          nutrients: {
            carbsGrams: { _tag: "Unknown" },
            energyKcal: { _tag: "Estimated", value: 120 },
            fatGrams: { _tag: "Recorded", value: 8 },
            fiberGrams: { _tag: "Unknown" },
            proteinGrams: { _tag: "Unknown" },
            saltGrams: { _tag: "Unknown" },
            saturatedFatGrams: { _tag: "Unknown" },
            sugarGrams: { _tag: "Unknown" },
          },
          updatedAt: 11,
        });
        const sourceLog = yield* _dailyLog({
          dateKey: "2026-06-09",
          planId: dailyPlanId,
        });
        const selection = yield* Schema.decodeEffect(
          Domain.ActiveMealPlanSelection
        )({ id: "active-meal-plan", planId: dailyPlanId, updatedAt: 0 });
        const memory = makeInMemoryNutritionStore({
          stores: {
            ...emptyStores,
            activeMealPlanSelections: [selection],
            dailyLogs: [sourceLog],
            mealEntries: [portionEntry, oneOffEntry],
            plans: [plans.daily, plans.rest],
          },
        });

        return yield* Effect.gen(function* () {
          const mealEntries = yield* MealEntries.MealEntries;
          const store = yield* Store.NutritionStore;
          const copied = yield* mealEntries.copyToMeal({
            input: {
              dateKey: "2026-06-10",
              mealId: "daily:dinner",
              mealEntryIds: [portionEntry.id, oneOffEntry.id],
            },
          });

          return {
            copied,
            insertCalls: memory.insertMealEntriesCalls(),
            portionEntry,
            stores: yield* store.readStores,
          };
        }).pipe(Effect.provide(_layer(memory)));
      })
    );
    const [copiedPortion, copiedOneOff] = result.copied.mealEntries;

    assert.equal(result.insertCalls, 1);
    assert.equal(result.stores.mealEntries.length, 4);
    assert.equal(
      result.stores.dailyLogs.find((log) => log.dateKey === "2026-06-10")
        ?.planId,
      dailyPlanId
    );
    assert.equal(copiedPortion?.kind, "catalog");
    assert.equal(copiedPortion?.dateKey, "2026-06-10");
    assert.notEqual(copiedPortion?.id, result.portionEntry.id);
    assert.deepEqual(
      copiedPortion?.kind === "catalog" ? copiedPortion.quantity : null,
      result.portionEntry.quantity
    );
    assert.equal(
      copiedPortion?.kind === "catalog" && copiedPortion.quantityAccuracy,
      "estimated"
    );
    assert.equal(
      copiedPortion?.kind === "catalog"
        ? Number(copiedPortion.nutritionMultiplier)
        : null,
      1.5
    );
    assert.equal(copiedOneOff?.kind, "one-off");
    assert.deepEqual(
      copiedOneOff?.kind === "one-off"
        ? copiedOneOff.nutrients.energyKcal
        : null,
      { _tag: "Estimated", value: 120 }
    );
  });

  it("copies nothing when the target meal is not in the day's plan", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const history = yield* _history;
        const memory = makeInMemoryNutritionStore({
          stores: {
            ...emptyStores,
            dailyLogs: history.dailyLogs,
            mealEntries: history.mealEntries,
            plans: Object.values(history.plans),
          },
        });
        const sourceEntry = history.mealEntries[2];

        return yield* Effect.gen(function* () {
          const mealEntries = yield* MealEntries.MealEntries;
          const store = yield* Store.NutritionStore;
          const outcome = yield* mealEntries
            .copyToMeal({
              input: {
                dateKey: "2026-06-09",
                mealId: "rest:evening",
                mealEntryIds: sourceEntry === undefined ? [] : [sourceEntry.id],
              },
            })
            .pipe(
              Effect.map(() => "Copied" as const),
              Effect.catchTag("MealNotFound", () =>
                Effect.succeed("MealNotFound" as const)
              )
            );

          return {
            insertCalls: memory.insertMealEntriesCalls(),
            outcome,
            stores: yield* store.readStores,
          };
        }).pipe(Effect.provide(_layer(memory)));
      })
    );

    assert.equal(result.outcome, "MealNotFound");
    assert.equal(result.insertCalls, 0);
    assert.equal(result.stores.mealEntries.length, 9);
  });

  it("creates the day on its first logged entry", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const plans = yield* _plans;
        const food = yield* Schema.decodeEffect(Domain.Food)({
          carbsGrams: 0,
          createdAt: 0,
          energyKcal: 110,
          fatGrams: 1,
          id: chickenId,
          name: "Chicken",
          origin: "user",
          proteinGrams: 23,
          updatedAt: 0,
        });
        const memory = makeInMemoryNutritionStore({
          stores: {
            ...emptyStores,
            foods: [food],
            plans: [plans.rest, plans.daily],
          },
        });

        return yield* Effect.gen(function* () {
          const mealEntries = yield* MealEntries.MealEntries;
          const store = yield* Store.NutritionStore;

          yield* mealEntries.create({
            input: {
              dateKey: "2026-06-10",
              foodId: chickenId,
              mealId: "daily:lunch",
              quantity: {
                _tag: "MeasuredFoodQuantity",
                amount: "200",
                unit: "g",
              },
            },
          });

          return yield* store.readStores;
        }).pipe(Effect.provide(_layer(memory)));
      })
    );

    assert.equal(result.dailyLogs.length, 1);
    assert.equal(result.dailyLogs[0]?.planId, dailyPlanId);
    assert.equal(result.mealEntries.length, 1);
  });
});

function _layer(memory: ReturnType<typeof makeInMemoryNutritionStore>) {
  return MealEntries.MealEntries.layer.pipe(
    Layer.provideMerge(memory.storeLayer),
    Layer.provideMerge(memory.cryptoLayer)
  );
}
