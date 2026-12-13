import { describe, expect, it } from "@effect/vitest";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { Backups } from "@mai/nutrition/services/backup";
import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { Effect } from "effect";

import { InProcessRemoteLayer } from "./in-process.ts";

const dateKey = "2026-06-20";

const unknownNutrients = {
  energyKcal: { _tag: "Unknown" },
  proteinGrams: { _tag: "Unknown" },
  carbsGrams: { _tag: "Unknown" },
  fatGrams: { _tag: "Unknown" },
  fiberGrams: { _tag: "Unknown" },
  sugarGrams: { _tag: "Unknown" },
  saturatedFatGrams: { _tag: "Unknown" },
  saltGrams: { _tag: "Unknown" },
} as const;

const createPlanAndFood = Effect.gen(function* () {
  const mealPlans = yield* MealPlans;
  const foods = yield* Foods;
  const created = yield* mealPlans.create({
    input: {
      name: "Training",
      meals: [{ name: "Breakfast" }, { name: "Dinner" }],
      proteinTargetGrams: "150",
      carbsTargetGrams: "250",
      fatTargetGrams: "70",
    },
  });
  yield* mealPlans.setActive({ input: { planId: created.plan.id } });
  const food = yield* foods.create({
    input: {
      name: "Oats",
      energyKcal: "389",
      proteinGrams: "17",
      carbsGrams: "66",
      fatGrams: "7",
    },
  });
  return { food: food.food, plan: created.plan };
});

describe("remote services", () => {
  it.effect("round trips plans, days, entries and reports", () =>
    Effect.gen(function* () {
      const { food, plan } = yield* createPlanAndFood;
      const mealPlans = yield* MealPlans;
      const dailyLogs = yield* DailyLogs;
      const mealEntries = yield* MealEntries;
      const nutritionReports = yield* NutritionReports;

      const plans = yield* mealPlans.list();
      expect(plans.map((candidate) => candidate.id)).toContain(plan.id);
      const missingPlan = yield* mealPlans
        .get({ input: { planId: "11111111-1111-4111-8111-111111111111" } })
        .pipe(Effect.flip);
      expect(missingPlan._tag).toBe("PlanNotFound");

      const day = yield* dailyLogs.openOrCreate({ input: { dateKey } });
      expect(day.dailyLog.planId).toBe(plan.id);
      const water = yield* dailyLogs.setWaterServings({
        input: { dateKey, waterServings: 3 },
      });
      expect(water.dailyLog.waterServings).toBe(3);

      const meal = yield* Effect.fromNullishOr(plan.meals[0]);
      const entry = yield* mealEntries.create({
        input: {
          dateKey,
          mealId: meal.id,
          foodId: food.id,
          quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
        },
      });
      expect(entry.mealEntry.foodId).toBe(food.id);
      const revised = yield* mealEntries.revise({
        input: {
          mealEntryId: entry.mealEntry.id,
          quantity: { _tag: "MeasuredFoodQuantity", amount: "100", unit: "g" },
        },
      });
      expect(revised.mealEntry.id).toBe(entry.mealEntry.id);
      const listed = yield* mealEntries.listForDay({ input: { dateKey } });
      expect(listed).toHaveLength(1);

      const report = yield* nutritionReports.getRange({
        input: { startDateKey: dateKey, endDateKey: dateKey },
      });
      expect(report.days.length).toBeGreaterThan(0);

      const deleted = yield* mealEntries.delete({
        input: { mealEntryId: entry.mealEntry.id },
      });
      expect(deleted.mealEntry.id).toBe(entry.mealEntry.id);
      const missingEntry = yield* mealEntries
        .delete({ input: { mealEntryId: entry.mealEntry.id } })
        .pipe(Effect.flip);
      expect(missingEntry._tag).toBe("MealEntryNotFound");
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );

  it.effect("creates a day on its first write, and needs a plan", () =>
    Effect.gen(function* () {
      const dailyLogs = yield* DailyLogs;
      const mealEntries = yield* MealEntries;
      const noPlans = yield* dailyLogs
        .setWaterServings({ input: { dateKey, waterServings: 1 } })
        .pipe(Effect.flip);
      expect(noPlans._tag).toBe("NoMealPlans");
      const noPlansForEntry = yield* mealEntries
        .createOneOff({
          input: {
            dateKey,
            mealId: "11111111-1111-4111-8111-111111111111",
            name: "Apple",
            amountDescription: "1",
            note: "",
            nutrients: unknownNutrients,
          },
        })
        .pipe(Effect.flip);
      expect(noPlansForEntry._tag).toBe("NoMealPlans");

      const { plan } = yield* createPlanAndFood;
      const mode = yield* dailyLogs.setMode({
        input: { dateKey, mode: "fasting" },
      });
      expect(mode.dailyLog.planId).toBe(plan.id);
      expect(mode.dailyLog.mode).toBe("fasting");
      const changed = yield* dailyLogs.changePlan({
        input: { dateKey: "2026-06-21", planId: plan.id },
      });
      expect(changed.dailyLog.dateKey).toBe("2026-06-21");
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );

  it.effect("round trips repeated meals and quick add", () =>
    Effect.gen(function* () {
      const { food, plan } = yield* createPlanAndFood;
      const mealEntries = yield* MealEntries;
      const breakfast = yield* Effect.fromNullishOr(plan.meals[0]);
      const dinner = yield* Effect.fromNullishOr(plan.meals[1]);
      const yesterday = "2026-06-19";

      yield* mealEntries.create({
        input: {
          dateKey: yesterday,
          mealId: breakfast.id,
          foodId: food.id,
          quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
          quantityAccuracy: "measured",
        },
      });
      yield* mealEntries.createOneOff({
        input: {
          dateKey: yesterday,
          mealId: breakfast.id,
          name: "Coffee",
          amountDescription: "1 cup",
          note: "",
          nutrients: unknownNutrients,
        },
      });

      const usage = yield* mealEntries.listFoodUsage();
      const foodUsage = yield* Effect.fromNullishOr(
        usage.find((candidate) => candidate.foodId === food.id)
      );
      expect(foodUsage.meals.map((meal) => meal.mealId)).toEqual([
        breakfast.id,
      ]);
      expect(foodUsage.meals[0]?.latestQuantityAccuracy).toBe("measured");

      const suggestions = yield* mealEntries.listRepeatSuggestions({
        input: { dateKey, planId: plan.id },
      });
      expect(suggestions.map((suggestion) => suggestion.mealId)).toEqual(
        plan.meals.map((meal) => meal.id)
      );
      const previous = yield* Effect.fromNullishOr(
        suggestions.find((suggestion) => suggestion.mealId === breakfast.id)
          ?.previous
      );
      expect(previous.dateKey).toBe(yesterday);
      expect(previous.entries.map((entry) => entry.kind).sort()).toEqual([
        "catalog",
        "one-off",
      ]);

      const copied = yield* mealEntries.copyToMeal({
        input: {
          dateKey,
          mealId: breakfast.id,
          mealEntryIds: previous.entries.map((entry) => entry.id),
        },
      });
      expect(copied._tag).toBe("CopiedMealEntries");
      expect(copied.mealEntries).toHaveLength(2);
      expect(
        copied.mealEntries.every(
          (entry) => entry.dateKey === dateKey && entry.mealId === breakfast.id
        )
      ).toBe(true);

      const quickAdded = yield* mealEntries.create({
        input: {
          dateKey,
          mealId: dinner.id,
          foodId: food.id,
          quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
          quantityAccuracy: foodUsage.meals[0]?.latestQuantityAccuracy,
        },
      });
      expect(quickAdded.mealEntry.quantityAccuracy).toBe("measured");
      const today = yield* mealEntries.listForDay({ input: { dateKey } });
      expect(today).toHaveLength(3);

      const missing = yield* mealEntries
        .copyToMeal({
          input: {
            dateKey,
            mealId: breakfast.id,
            mealEntryIds: ["11111111-1111-4111-8111-111111111111"],
          },
        })
        .pipe(Effect.flip);
      expect(missing._tag).toBe("MealEntryNotFound");
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );

  it.effect("round trips body weights and their report", () =>
    Effect.gen(function* () {
      const bodyWeights = yield* BodyWeights;
      const bodyWeightReports = yield* BodyWeightReports;
      const saved = yield* bodyWeights.save({
        input: { dateKey, weightKilograms: "72.4" },
      });
      expect(saved.bodyWeightEntry.weightKilograms).toBe(72.4);
      const found = yield* bodyWeights.findByDate({ input: { dateKey } });
      expect(found?.weightKilograms).toBe(72.4);
      const report = yield* bodyWeightReports.getRange({
        input: { startDateKey: "2026-06-14", endDateKey: dateKey },
      });
      expect(report.entries).toHaveLength(1);
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );

  it.effect("round trips backups and food catalogs", () =>
    Effect.gen(function* () {
      yield* createPlanAndFood;
      const backups = yield* Backups;
      const transfers = yield* FoodCatalogTransfers;
      const exported = yield* backups.exportToJson();
      const foodNames = exported.backup.stores.foods.map((food) => food.name);
      expect(foodNames).toContain("Oats");
      const imported = yield* backups.importFromJson({
        input: { json: exported.json },
      });
      expect(imported.backup.stores.foods).toHaveLength(foodNames.length);
      const catalog = yield* transfers.exportToJson();
      const preview = yield* transfers.previewImportFromJson({
        input: { json: catalog.json },
      });
      expect(preview.candidates).toHaveLength(
        catalog.catalog.stores.foods.length
      );
      const invalid = yield* backups
        .importFromJson({ input: { json: "{}" } })
        .pipe(Effect.flip);
      expect(invalid._tag).toBe("SchemaError");
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );

  it.effect("round trips recordable and recorded events", () =>
    Effect.gen(function* () {
      const recordableEvents = yield* RecordableEvents;
      const recordedEvents = yield* RecordedEvents;
      const created = yield* recordableEvents.create({
        input: { emoji: "🚶", name: "Walk" },
      });
      const duplicate = yield* recordableEvents
        .create({ input: { emoji: "🚶", name: "Walk" } })
        .pipe(Effect.flip);
      expect(duplicate._tag).toBe("RecordableEventNameAlreadyExists");
      const recorded = yield* recordedEvents.recordOnPastDay({
        input: {
          dateKey: "2020-01-01",
          recordableEventId: created.recordableEvent.id,
        },
      });
      const range = yield* recordedEvents.listRange({
        input: { startDateKey: "2020-01-01", endDateKey: "2020-01-01" },
      });
      expect(range.map((event) => event.id)).toEqual([
        recorded.recordedEvent.id,
      ]);
      const archived = yield* recordableEvents.archive({
        input: { recordableEventId: created.recordableEvent.id },
      });
      expect(archived.recordableEvent.archivedAt).toBeDefined();
      const refused = yield* recordedEvents
        .recordNow({
          input: { recordableEventId: created.recordableEvent.id },
        })
        .pipe(Effect.flip);
      expect(refused._tag).toBe("RecordableEventArchived");
      yield* recordableEvents.unarchive({
        input: { recordableEventId: created.recordableEvent.id },
      });
      const now = yield* recordedEvents.recordNow({
        input: { recordableEventId: created.recordableEvent.id },
      });
      const removed = yield* recordedEvents.delete({
        input: { recordedEventId: now.recordedEvent.id },
      });
      expect(removed.recordedEvent.id).toBe(now.recordedEvent.id);
      const list = yield* recordableEvents.list();
      expect(list).toHaveLength(1);
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );
  it.effect(
    "fails invalid input with a typed SchemaError, like the local services",
    () =>
      Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        const recordedEvents = yield* RecordedEvents;
        const bodyWeights = yield* BodyWeights;
        const emptyCopy = yield* mealEntries
          .copyToMeal({
            input: {
              dateKey,
              mealId: "11111111-1111-4111-8111-111111111111",
              mealEntryIds: [],
            },
          })
          .pipe(Effect.flip);
        expect(emptyCopy._tag).toBe("SchemaError");
        const malformedDay = yield* mealEntries
          .listForDay({ input: { dateKey: "20-06-2026" } })
          .pipe(Effect.flip);
        expect(malformedDay._tag).toBe("SchemaError");
        const malformedRange = yield* recordedEvents
          .listRange({
            input: { startDateKey: "not-a-day", endDateKey: dateKey },
          })
          .pipe(Effect.flip);
        expect(malformedRange._tag).toBe("SchemaError");
        const malformedWeight = yield* bodyWeights
          .findByDate({ input: { dateKey: "yesterday" } })
          .pipe(Effect.flip);
        expect(malformedWeight._tag).toBe("SchemaError");
      }).pipe(Effect.provide(InProcessRemoteLayer))
  );
});
