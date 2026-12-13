import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { ActivityId } from "@mai/api/activity";
import { ActivityLog } from "@mai/api/services/activity-log";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect } from "effect";

export const setupPlan = Effect.gen(function* () {
  const mealPlans = yield* MealPlans;
  const created = yield* mealPlans.create({
    input: {
      name: "Training",
      meals: [{ name: "Breakfast" }, { name: "Lunch" }, { name: "Dinner" }],
      proteinTargetGrams: "150",
      carbsTargetGrams: "250",
      fatTargetGrams: "70",
    },
  });
  yield* mealPlans.setActive({ input: { planId: created.plan.id } });
  const [breakfast, lunch, dinner] = created.plan.meals;
  if (breakfast === undefined || lunch === undefined || dinner === undefined) {
    return yield* Effect.die("The plan has three meals.");
  }
  return { plan: created.plan, breakfast, lunch, dinner };
});

export const createFood = ({
  name,
  energyKcal,
}: {
  readonly name: string;
  readonly energyKcal: string;
}) =>
  Effect.gen(function* () {
    const foods = yield* Foods;
    const created = yield* foods.create({
      input: {
        name,
        energyKcal,
        proteinGrams: "10",
        carbsGrams: "10",
        fatGrams: "1",
      },
    });
    return created.food;
  });

export const logGrams = (options: {
  readonly dateKey: string;
  readonly mealId: string;
  readonly foodId: string;
  readonly grams: number;
  readonly estimated?: boolean;
}) =>
  Effect.gen(function* () {
    const mealEntries = yield* MealEntries;
    const created = yield* mealEntries.create({
      input: {
        dateKey: options.dateKey,
        mealId: options.mealId,
        foodId: options.foodId,
        quantity: {
          _tag: "MeasuredFoodQuantity",
          amount: String(options.grams),
          unit: "g",
        },
        quantityAccuracy: options.estimated === true ? "estimated" : "measured",
      },
    });
    return created.mealEntry;
  });

export const latestActivity = Effect.gen(function* () {
  const activity = yield* ActivityLog;
  const page = yield* activity.list({ input: { limit: 1 } });
  const [latest] = page.entries;
  if (latest === undefined) {
    return yield* Effect.die("No activity was recorded.");
  }
  return latest;
});

export const undo = (activityId: number) =>
  Effect.gen(function* () {
    const activity = yield* ActivityLog;
    return yield* activity.undo({
      input: { activityId: ActivityId.make(activityId) },
    });
  });

export const seedPhoneData = (day: string) =>
  Effect.gen(function* () {
    const { lunch } = yield* setupPlan;
    const rice = yield* createFood({ name: "Rice", energyKcal: "350" });
    const butter = yield* createFood({ name: "Butter", energyKcal: "717" });
    const entry = yield* logGrams({
      dateKey: day,
      mealId: lunch.id,
      foodId: rice.id,
      grams: 80,
    });
    const entryActivity = yield* latestActivity;
    const bodyWeights = yield* BodyWeights;
    yield* bodyWeights.save({
      input: { dateKey: day, weightKilograms: "74.1" },
    });
    const dailyLogs = yield* DailyLogs;
    yield* dailyLogs.setWaterServings({
      input: { dateKey: day, waterServings: 3 },
    });
    const recordableEvents = yield* RecordableEvents;
    const walk = yield* recordableEvents.create({
      input: { emoji: "🚶", name: "Walk" },
    });
    return {
      lunch,
      rice,
      butter,
      entry,
      entryActivity,
      walk: walk.recordableEvent,
    };
  });
