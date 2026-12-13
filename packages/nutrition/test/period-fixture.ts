import { Effect, Layer, Schema } from "effect";

import {
  BodyWeightReports,
  Domain,
  NutritionReports,
  Store,
} from "../src/index.ts";

export const planId = "10000000-0000-4000-8000-000000000001";
export const baseFoodId = "20000000-0000-4000-8000-000000000001";
export const butterFoodId = "20000000-0000-4000-8000-000000000002";

export const planInput: typeof Domain.Plan.Encoded = {
  carbsTargetGrams: 200,
  createdAt: 0,
  fatTargetGrams: 50,
  fiberTargetGrams: 30,
  id: planId,
  meals: [
    { createdAt: 0, id: "breakfast", name: "Breakfast", position: 0 },
    { createdAt: 0, id: "lunch", name: "Lunch", position: 1 },
    { createdAt: 0, id: "dinner", name: "Dinner", position: 2 },
  ],
  name: "Maintenance",
  proteinTargetGrams: 100,
  saturatedFatTargetGrams: 20,
};

export const planEnergyKcal = 100 * 4 + 200 * 4 + 50 * 9;

const baseFoodInput: typeof Domain.Food.Encoded = {
  carbsGrams: 200,
  createdAt: 0,
  energyKcal: planEnergyKcal,
  fatGrams: 50,
  fiberGrams: 30,
  id: baseFoodId,
  name: "Plan day",
  origin: "user",
  proteinGrams: 100,
  saltGrams: 1,
  saturatedFatGrams: 10,
  sugarGrams: 10,
  updatedAt: 0,
};

const butterFoodInput: typeof Domain.Food.Encoded = {
  carbsGrams: 0,
  createdAt: 0,
  energyKcal: 0,
  fatGrams: 0,
  fiberGrams: 0,
  id: butterFoodId,
  name: "Saturated fat only",
  origin: "user",
  proteinGrams: 0,
  saltGrams: 0,
  saturatedFatGrams: 15,
  sugarGrams: 0,
  updatedAt: 0,
};

export type EntrySpec =
  | {
      readonly kind: "catalog";
      readonly accuracy: "measured" | "estimated";
      readonly food: "base" | "butter";
      readonly mealId: "breakfast" | "lunch" | "dinner";
      readonly multiplier: number;
    }
  | {
      readonly kind: "one-off";
      readonly energy:
        | { readonly _tag: "Unknown" }
        | { readonly _tag: "Recorded" | "Estimated"; readonly value: number };
      readonly mealId: "breakfast" | "lunch" | "dinner";
    };

export type DaySpec = {
  readonly dateKey: string;
  readonly mode: "eating" | "fasting" | "not-recorded";
  readonly entries: readonly EntrySpec[];
};

export type WeightSpec = {
  readonly dateKey: string;
  readonly weightKilograms: number;
};

export const planDay = ({
  dateKey,
  multiplier,
}: {
  readonly dateKey: string;
  readonly multiplier: number;
}): DaySpec => ({
  dateKey,
  entries: [
    {
      accuracy: "measured",
      food: "base",
      kind: "catalog",
      mealId: "lunch",
      multiplier,
    },
  ],
  mode: "eating",
});

const unknownNutrient = { _tag: "Unknown" } as const;

export const makeStores = Effect.fn("makeStores")(function* ({
  days,
  weights,
}: {
  readonly days: readonly DaySpec[];
  readonly weights: readonly WeightSpec[];
}) {
  const plan = yield* Schema.decodeEffect(Domain.Plan)(planInput);
  const foods = yield* Effect.forEach(
    [baseFoodInput, butterFoodInput],
    (food) => Schema.decodeEffect(Domain.Food)(food)
  );
  const selection = yield* Schema.decodeEffect(Domain.ActiveMealPlanSelection)({
    id: "active-meal-plan",
    planId,
    updatedAt: 0,
  });
  const dailyLogs = yield* Effect.forEach(days, (day) =>
    Schema.decodeEffect(Domain.DailyLog)({
      createdAt: 0,
      dateKey: day.dateKey,
      mode: day.mode,
      planId,
      updatedAt: 0,
    })
  );
  const entryInputs = days.flatMap((day, dayIndex) =>
    day.entries.map((entry, entryIndex): typeof Domain.MealEntry.Encoded => {
      const id = `30000000-0000-4000-8000-${String(dayIndex * 100 + entryIndex).padStart(12, "0")}`;

      return entry.kind === "catalog"
        ? {
            createdAt: 0,
            dateKey: day.dateKey,
            foodId: entry.food === "base" ? baseFoodId : butterFoodId,
            id,
            kind: "catalog",
            mealId: entry.mealId,
            nutritionMultiplier: entry.multiplier,
            quantity: {
              _tag: "MeasuredFoodQuantity",
              amount: entry.multiplier * 100,
              unit: "g",
            },
            quantityAccuracy: entry.accuracy,
            updatedAt: 0,
          }
        : {
            amountDescription: "",
            createdAt: 0,
            dateKey: day.dateKey,
            id,
            kind: "one-off",
            mealId: entry.mealId,
            name: "Restaurant plate",
            note: "",
            nutrients: {
              carbsGrams: unknownNutrient,
              energyKcal: entry.energy,
              fatGrams: unknownNutrient,
              fiberGrams: unknownNutrient,
              proteinGrams: unknownNutrient,
              saltGrams: unknownNutrient,
              saturatedFatGrams: unknownNutrient,
              sugarGrams: unknownNutrient,
            },
            updatedAt: 0,
          };
    })
  );
  const mealEntries = yield* Effect.forEach(entryInputs, (entry) =>
    Schema.decodeEffect(Domain.MealEntry)(entry)
  );
  const bodyWeightEntries = yield* Effect.forEach(weights, (weight) =>
    Schema.decodeEffect(Domain.BodyWeightEntry)({
      createdAt: 0,
      dateKey: weight.dateKey,
      updatedAt: 0,
      weightKilograms: weight.weightKilograms,
    })
  );

  return {
    activeMealPlanSelections: [selection],
    bodyWeightEntries,
    dailyLogs,
    foods,
    mealEntries,
    plans: [plan],
  } satisfies Store.NutritionStores;
});

export const loadPeriod = Effect.fn("loadPeriod")(
  function* ({
    endDateKey,
    startDateKey,
    weightStartDateKey,
  }: {
    readonly endDateKey: string;
    readonly startDateKey: string;
    readonly stores: Store.NutritionStores;
    readonly weightStartDateKey: string;
  }) {
    const nutritionReports = yield* NutritionReports.NutritionReports;
    const bodyWeightReports = yield* BodyWeightReports.BodyWeightReports;
    const nutrition = yield* nutritionReports.getRange({
      input: { endDateKey, startDateKey },
    });
    const weight = yield* bodyWeightReports.getRange({
      input: { endDateKey, startDateKey: weightStartDateKey },
    });

    return { nutrition, weight };
  },
  (effect, { stores }) =>
    effect.pipe(
      Effect.provide(
        Layer.mergeAll(
          NutritionReports.NutritionReports.layer,
          BodyWeightReports.BodyWeightReports.layer
        ).pipe(
          Layer.provide(
            Layer.succeed(Store.NutritionStore, memoryStore(stores))
          )
        )
      )
    )
);

export const memoryStore = (
  stores: Store.NutritionStores
): Store.NutritionStore["Service"] => ({
  applyFoodEdit: () => Effect.void,
  countMealEntriesByDate: (dateKey) =>
    Effect.succeed(
      stores.mealEntries.filter((mealEntry) => mealEntry.dateKey === dateKey)
        .length
    ),
  countMealEntriesByFood: (foodId) =>
    Effect.succeed(
      stores.mealEntries
        .filter(Domain.isCatalogMealEntry)
        .filter((mealEntry) => mealEntry.foodId === foodId).length
    ),
  countMealEntriesByMealIds: (mealIds) =>
    Effect.succeed(
      stores.mealEntries.filter((mealEntry) =>
        mealIds.includes(mealEntry.mealId)
      ).length
    ),
  deleteBodyWeightEntry: () => Effect.void,
  deleteDailyLog: () => Effect.void,
  deleteMealEntry: () => Effect.void,
  findMealEntriesForRecentDays: () => Effect.succeed([]),
  deleteUnusedUserFood: () => Effect.succeed(false),
  findActiveMealPlanSelectionById: (activeMealPlanSelectionId) =>
    Effect.succeed(
      stores.activeMealPlanSelections.filter(
        (selection) => selection.id === activeMealPlanSelectionId
      )
    ),
  findBodyWeightEntriesByRange: ({ endDateKey, startDateKey }) =>
    Effect.succeed(
      stores.bodyWeightEntries.filter(
        (entry) => entry.dateKey >= startDateKey && entry.dateKey <= endDateKey
      )
    ),
  findBodyWeightEntryByDateKey: (dateKey) =>
    Effect.succeed(
      stores.bodyWeightEntries.filter((entry) => entry.dateKey === dateKey)
    ),
  findDailyLogByDateKey: (dateKey) =>
    Effect.succeed(
      stores.dailyLogs.filter((dailyLog) => dailyLog.dateKey === dateKey)
    ),
  findDailyLogsByPlan: (planIdToFind) =>
    Effect.succeed(
      stores.dailyLogs.filter((dailyLog) => dailyLog.planId === planIdToFind)
    ),
  findDailyLogsByRange: ({ endDateKey, startDateKey }) =>
    Effect.succeed(
      stores.dailyLogs.filter(
        (dailyLog) =>
          dailyLog.dateKey >= startDateKey && dailyLog.dateKey <= endDateKey
      )
    ),
  findFoodById: (foodId) =>
    Effect.succeed(stores.foods.filter((food) => food.id === foodId)),
  findFoodsByIds: (foodIds) =>
    Effect.succeed(stores.foods.filter((food) => foodIds.includes(food.id))),
  findFoodsByName: (name) =>
    Effect.succeed(stores.foods.filter((food) => food.name === name)),
  findLatestPlan: Effect.succeed(stores.plans.slice(-1)),
  findMealEntriesByDate: (dateKey) =>
    Effect.succeed(
      stores.mealEntries.filter((mealEntry) => mealEntry.dateKey === dateKey)
    ),
  findMealEntriesByFood: (foodId) =>
    Effect.succeed(
      stores.mealEntries
        .filter(Domain.isCatalogMealEntry)
        .filter((mealEntry) => mealEntry.foodId === foodId)
    ),
  findMealEntriesByRange: ({ endDateKey, startDateKey }) =>
    Effect.succeed(
      stores.mealEntries.filter(
        (mealEntry) =>
          mealEntry.dateKey >= startDateKey && mealEntry.dateKey <= endDateKey
      )
    ),
  findMealEntriesForFoodUsage: Effect.succeed(
    stores.mealEntries.filter(Domain.isCatalogMealEntry)
  ),
  findMealEntryById: (mealEntryId) =>
    Effect.succeed(
      stores.mealEntries.filter((mealEntry) => mealEntry.id === mealEntryId)
    ),
  findOneOffMealEntries: Effect.succeed(
    stores.mealEntries.filter(Domain.isOneOffMealEntry)
  ),
  findPlanById: (planIdToFind) =>
    Effect.succeed(stores.plans.filter((plan) => plan.id === planIdToFind)),
  findPlansByIds: (planIds) =>
    Effect.succeed(stores.plans.filter((plan) => planIds.includes(plan.id))),
  findPlansByName: (name) =>
    Effect.succeed(stores.plans.filter((plan) => plan.name === name)),
  insertFood: () => Effect.void,
  insertMealEntry: () => Effect.void,
  insertPlan: () => Effect.void,
  listBodyWeightEntries: Effect.succeed(stores.bodyWeightEntries),
  listDailyLogs: Effect.succeed(stores.dailyLogs),
  listFoods: Effect.succeed(stores.foods),
  listMealEntries: Effect.succeed(stores.mealEntries),
  listPlans: Effect.succeed(stores.plans),
  readStores: Effect.succeed(stores),
  replaceStores: () => Effect.void,
  upsertActiveMealPlanSelection: () => Effect.void,
  upsertBodyWeightEntry: () => Effect.void,
  upsertDailyLog: () => Effect.void,
  upsertFood: () => Effect.void,
  upsertFoods: () => Effect.void,
  upsertMealEntries: () => Effect.void,
  insertMealEntries: () => Effect.void,
  upsertMealEntry: () => Effect.void,
  upsertPlans: () => Effect.void,
});
