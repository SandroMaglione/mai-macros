import { Array, Option, Order, Schema } from "effect";

import {
  type DailyLog,
  DateKey,
  isCatalogMealEntry,
  MealEntry,
  MealId,
  type Plan,
  type PlanMeal,
} from "./domain.ts";

export const PreviousMealLookbackDays = 30;

export const UsualMealWindowDays = 7;

export const UsualMealMinimumDays = 3;

export const PreviousMeal = Schema.Struct({
  dateKey: DateKey.annotate({
    description: "The earlier day whose meal is repeated.",
  }),
  mealName: Schema.String,
  entries: Schema.Array(MealEntry),
});

export type PreviousMeal = typeof PreviousMeal.Type;

export const UsualMeal = Schema.Struct({
  entries: Schema.Array(MealEntry).annotate({
    description:
      "For each usual food, its entries in the meal on the most recent day it appeared there.",
  }),
  matchingDays: Schema.Int.annotate({
    description:
      "Days in the window on which the meal contained every usual food.",
  }),
  windowDays: Schema.Int.annotate({
    description: "Comparable eating days considered, at most seven.",
  }),
  sameAsPrevious: Schema.Boolean.annotate({
    description:
      "True when the usual meal has the same foods and quantities as the previous meal.",
  }),
});

export type UsualMeal = typeof UsualMeal.Type;

export const MealRepeatSuggestion = Schema.Struct({
  mealId: MealId,
  previous: Schema.NullOr(PreviousMeal),
  usual: Schema.NullOr(UsualMeal),
});

export type MealRepeatSuggestion = typeof MealRepeatSuggestion.Type;

export type MealRepeatSourceDay = {
  readonly dailyLog: DailyLog;
  readonly plan: Plan;
  readonly mealEntries: readonly MealEntry[];
};

const _mealPositionOrder = Order.mapInput(
  Order.Number,
  (meal: PlanMeal) => meal.position
);

const _normalizedMealName = (name: string) => name.trim().toLowerCase();

export const matchPlanMeal = ({
  sourcePlan,
  targetMealId,
  targetPlan,
}: {
  readonly sourcePlan: Plan;
  readonly targetMealId: MealId;
  readonly targetPlan: Plan;
}): Option.Option<PlanMeal> => {
  const targetMeals = Array.sort(targetPlan.meals, _mealPositionOrder);
  const sourceMeals = Array.sort(sourcePlan.meals, _mealPositionOrder);
  const targetMealIndex = targetMeals.findIndex(
    (meal) => meal.id === targetMealId
  );
  const targetMeal = targetMeals[targetMealIndex];

  if (targetMeal === undefined) {
    return Option.none();
  }

  if (sourcePlan.id === targetPlan.id) {
    const sameMeal = sourceMeals.find((meal) => meal.id === targetMealId);

    if (sameMeal !== undefined) {
      return Option.some(sameMeal);
    }
  }

  return Array.findFirst(
    sourceMeals,
    (meal) =>
      _normalizedMealName(meal.name) === _normalizedMealName(targetMeal.name)
  ).pipe(Option.orElse(() => Array.get(sourceMeals, targetMealIndex)));
};

const _quantityKey = (entry: MealEntry) =>
  entry.kind === "one-off"
    ? `one-off:${entry.name}:${entry.amountDescription}`
    : entry.quantity._tag === "MeasuredFoodQuantity"
      ? `${entry.foodId}:${entry.quantity.amount}${entry.quantity.unit}`
      : `${entry.foodId}:${entry.quantity.count}x${entry.quantity.portionId}`;

export const buildMealRepeatSuggestion = ({
  sourceDays,
  targetMealId,
  targetPlan,
}: {
  readonly sourceDays: readonly MealRepeatSourceDay[];
  readonly targetMealId: MealId;
  readonly targetPlan: Plan;
}): MealRepeatSuggestion => {
  const comparableDays = sourceDays.flatMap((day) =>
    matchPlanMeal({
      sourcePlan: day.plan,
      targetMealId,
      targetPlan,
    }).pipe(
      Option.match({
        onNone: () => [],
        onSome: (meal) => [
          {
            dateKey: day.dailyLog.dateKey,
            meal,
            mealEntries: day.mealEntries.filter(
              (entry) => entry.mealId === meal.id
            ),
          },
        ],
      })
    )
  );
  const previousDay = comparableDays.find((day) =>
    Array.isReadonlyArrayNonEmpty(day.mealEntries)
  );
  const previous: PreviousMeal | null =
    previousDay === undefined
      ? null
      : {
          dateKey: previousDay.dateKey,
          mealName: previousDay.meal.name,
          entries: previousDay.mealEntries,
        };
  const window = comparableDays.slice(0, UsualMealWindowDays);

  if (window.length < UsualMealMinimumDays) {
    return { mealId: targetMealId, previous, usual: null };
  }

  const windowFoodIds = window.map((day) =>
    Array.dedupe(
      day.mealEntries.filter(isCatalogMealEntry).map((entry) => entry.foodId)
    )
  );
  const usualFoodIds = Array.dedupe(windowFoodIds.flat()).filter(
    (foodId) =>
      windowFoodIds.filter((foodIds) => foodIds.includes(foodId)).length * 2 >
      window.length
  );

  if (!Array.isReadonlyArrayNonEmpty(usualFoodIds)) {
    return { mealId: targetMealId, previous, usual: null };
  }

  const usualEntries = usualFoodIds
    .flatMap((foodId) => {
      const sourceDay = window.find((day) =>
        day.mealEntries.some(
          (entry) => isCatalogMealEntry(entry) && entry.foodId === foodId
        )
      );

      return sourceDay === undefined
        ? []
        : [
            {
              dayIndex: window.indexOf(sourceDay),
              entries: sourceDay.mealEntries.filter(
                (entry) => isCatalogMealEntry(entry) && entry.foodId === foodId
              ),
              entryIndex: sourceDay.mealEntries.findIndex(
                (entry) => isCatalogMealEntry(entry) && entry.foodId === foodId
              ),
            },
          ];
    })
    .sort((left, right) =>
      left.dayIndex === right.dayIndex
        ? left.entryIndex - right.entryIndex
        : left.dayIndex - right.dayIndex
    )
    .flatMap(({ entries }) => entries);
  const matchingDays = windowFoodIds.filter((foodIds) =>
    usualFoodIds.every((foodId) => foodIds.includes(foodId))
  ).length;

  return {
    mealId: targetMealId,
    previous,
    usual: {
      entries: usualEntries,
      matchingDays,
      windowDays: window.length,
      sameAsPrevious:
        previous !== null &&
        Array.join(previous.entries.map(_quantityKey).sort(), "|") ===
          Array.join(usualEntries.map(_quantityKey).sort(), "|"),
    },
  };
};

export const groupMealRepeatSourceDays = ({
  dailyLogs,
  mealEntries,
  plans,
}: {
  readonly dailyLogs: readonly DailyLog[];
  readonly mealEntries: readonly MealEntry[];
  readonly plans: readonly Plan[];
}): readonly MealRepeatSourceDay[] => {
  const dateKeys = Array.dedupe(mealEntries.map((entry) => entry.dateKey))
    .sort()
    .reverse();

  return dateKeys.flatMap((dateKey) => {
    const dailyLog = dailyLogs.find(
      (candidate) => candidate.dateKey === dateKey
    );
    const plan =
      dailyLog === undefined
        ? undefined
        : plans.find((candidate) => candidate.id === dailyLog.planId);

    return dailyLog === undefined || plan === undefined
      ? []
      : [
          {
            dailyLog,
            plan,
            mealEntries: mealEntries.filter(
              (entry) => entry.dateKey === dateKey
            ),
          },
        ];
  });
};
