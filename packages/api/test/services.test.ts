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
});
