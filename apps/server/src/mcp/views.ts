import type {
  FoodMatch,
  FoodView,
  MealView,
  Nutrients,
  RecordedEntry,
  TargetProgress,
} from "@mai/api/mcp/tools";
import type { LocalEventTime } from "@mai/event-tracking/event-time";
import type {
  Food,
  FoodPrice,
  LoggedFoodQuantity,
  MealEntry,
  Plan,
} from "@mai/nutrition/domain";
import { massGramsFromQuantity } from "@mai/nutrition/measurements";
import {
  NutrientNames,
  calculateMealEntriesNutrientTotals,
  calculateNutrientBreakdown,
  evaluateNutrientTarget,
  getPlanNutrientTargets,
  resolveMealEntryNutrients,
} from "@mai/nutrition/reporting";
import type {
  MealEntriesNutrientTotals,
  NutrientName,
} from "@mai/nutrition/reporting";
import type { FoodEditUsage } from "@mai/nutrition/services/foods";
import { foodNutrition } from "@mai/nutrition/utils";
import { Array, Order } from "effect";

import { formatAmount, nutrientDecimals, roundTo } from "./answers.ts";
import { timeText } from "./owner-day.ts";
import type { StoredTime } from "./owner-day.ts";

export const nutrientsOf = (
  breakdown: MealEntriesNutrientTotals
): Nutrients => {
  const value = (name: NutrientName) =>
    breakdown.coverage[name] > 0 || breakdown.entriesCount === 0
      ? roundTo({
          value: breakdown.totals[name],
          decimals: nutrientDecimals(name),
        })
      : null;
  return {
    energyKcal: value("energyKcal"),
    proteinGrams: value("proteinGrams"),
    carbsGrams: value("carbsGrams"),
    fatGrams: value("fatGrams"),
    fiberGrams: value("fiberGrams"),
    sugarGrams: value("sugarGrams"),
    saturatedFatGrams: value("saturatedFatGrams"),
    saltGrams: value("saltGrams"),
  };
};

const _formatNumber = (value: number) => String(Math.round(value * 100) / 100);

export const describeQuantity = (quantity: LoggedFoodQuantity) =>
  quantity._tag === "MeasuredFoodQuantity"
    ? `${_formatNumber(quantity.amount)} ${quantity.unit}`
    : `${_formatNumber(quantity.count)} × ${quantity.portionName} (${_formatNumber(quantity.portionSize.amount)} ${quantity.portionSize.unit})`;

export const entryView = (options: {
  readonly entry: MealEntry;
  readonly foods: readonly Food[];
  readonly timeOf: (stored: StoredTime) => LocalEventTime;
}): RecordedEntry => {
  const { entry } = options;
  const time = timeText(
    options.timeOf({
      at: entry.eatenAt,
      dateKey: entry.dateKey,
      details: entry,
    })
  );
  if (entry.kind === "one-off") {
    const breakdown = calculateNutrientBreakdown([entry.nutrients]);
    return {
      entryId: entry.id,
      kind: "one-off",
      name: entry.name,
      brand: null,
      foodId: null,
      amount: entry.amountDescription,
      grams: null,
      amountAccuracy: "unspecified",
      nutrientsEstimated: NutrientNames.some(
        (name) => entry.nutrients[name]._tag === "Estimated"
      ),
      nutrients: nutrientsOf(breakdown),
      time,
    };
  }
  const food = options.foods.find((candidate) => candidate.id === entry.foodId);
  const grams =
    food === undefined
      ? undefined
      : massGramsFromQuantity({ food, quantity: entry.quantity });
  return {
    entryId: entry.id,
    kind: "catalog",
    name: food?.name ?? "Unknown food",
    brand: food?.brand ?? null,
    foodId: entry.foodId,
    amount: describeQuantity(entry.quantity),
    grams: grams === undefined ? null : Math.round(grams * 10) / 10,
    amountAccuracy: entry.quantityAccuracy,
    nutrientsEstimated: entry.quantityAccuracy === "estimated",
    nutrients: nutrientsOf(
      calculateNutrientBreakdown([
        resolveMealEntryNutrients({ food, mealEntry: entry }),
      ])
    ),
    time,
  };
};

export const totalsOf = (options: {
  readonly entries: readonly MealEntry[];
  readonly foods: readonly Food[];
}) =>
  calculateMealEntriesNutrientTotals({
    foods: options.foods,
    mealEntries: options.entries,
  });

const NutrientLabels: Record<NutrientName, string> = {
  energyKcal: "Energy",
  proteinGrams: "Protein",
  carbsGrams: "Carbs",
  fatGrams: "Fat",
  fiberGrams: "Fiber",
  sugarGrams: "Sugar",
  saturatedFatGrams: "Saturated fat",
  saltGrams: "Salt",
};

export const targetsOf = (options: {
  readonly plan: Plan;
  readonly breakdown: MealEntriesNutrientTotals;
}): readonly TargetProgress[] =>
  getPlanNutrientTargets({ plan: options.plan }).map((target) => {
    const name = target.nutrientName;
    const consumed = options.breakdown.totals[name];
    const status = evaluateNutrientTarget({ target, value: consumed }).status;
    const complete = options.breakdown.missing[name] === 0;
    const upTo = target.upperBound ?? target.amount;
    const from = target.lowerBound ?? target.amount;
    const amount = (value: number) =>
      `${formatAmount({ value, decimals: nutrientDecimals(name) })} ${name === "energyKcal" ? "kcal" : "g"}`;
    const verdict =
      status === "below"
        ? `${amount(from - consumed)} to go`
        : status === "above"
          ? target.semantics === "minimum"
            ? `${amount(consumed - upTo)} over ${amount(upTo)}, the most that counts as on target`
            : `${amount(consumed - upTo)} over the target`
          : target.semantics === "maximum"
            ? `${amount(target.amount - consumed)} left`
            : consumed > target.amount
              ? `target reached, ${amount(consumed - target.amount)} past it; up to ${amount(upTo)} still counts as on target`
              : `target reached; up to ${amount(upTo)} still counts as on target`;
    return {
      nutrient: name,
      target: target.amount,
      semantics: target.semantics,
      onTargetFrom: target.lowerBound ?? null,
      onTargetUpTo: upTo,
      consumed,
      remaining: target.amount - consumed,
      status,
      outsideBy:
        status === "below"
          ? from - consumed
          : status === "above"
            ? consumed - upTo
            : null,
      complete,
      text: `${NutrientLabels[name]} ${amount(consumed)} of ${target.semantics === "minimum" ? "at least" : "at most"} ${amount(target.amount)}: ${verdict}.${complete ? "" : " Some entries have no value for it, so the real total may be higher."}`,
    };
  });

export const mealViews = (options: {
  readonly plan: Plan;
  readonly entries: readonly MealEntry[];
  readonly foods: readonly Food[];
  readonly timeOf: (stored: StoredTime) => LocalEventTime;
}): readonly MealView[] =>
  Array.sort(
    options.plan.meals,
    Order.mapInput(Order.Number, (meal: Plan["meals"][number]) => meal.position)
  ).map((meal) => {
    const entries = options.entries.filter((entry) => entry.mealId === meal.id);
    return {
      meal: meal.name,
      mealId: meal.id,
      entries: entries.map((entry) =>
        entryView({
          entry,
          foods: options.foods,
          timeOf: options.timeOf,
        })
      ),
      totals: nutrientsOf(totalsOf({ entries, foods: options.foods })),
    };
  });

const MassFactors: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
  ml: 1,
  l: 1000,
};

export const foodMatch = (options: {
  readonly food: Food;
  readonly lastLogged: string | null;
}): FoodMatch => {
  const { food } = options;
  const reference = food.nutritionReference;
  const factor = 100 / (reference.amount * (MassFactors[reference.unit] ?? 1));
  const nutrition = foodNutrition(food);
  const scaled = (value: number | undefined) =>
    value === undefined ? null : Math.round(value * factor * 10) / 10;
  return {
    foodId: food.id,
    name: food.name,
    brand: food.brand ?? null,
    per: reference.unit === "ml" || reference.unit === "l" ? "100 ml" : "100 g",
    nutrients: {
      energyKcal: Math.round(nutrition.energyKcal * factor),
      proteinGrams: scaled(nutrition.proteinGrams),
      carbsGrams: scaled(nutrition.carbsGrams),
      fatGrams: scaled(nutrition.fatGrams),
      fiberGrams: scaled(nutrition.fiberGrams),
      sugarGrams: scaled(nutrition.sugarGrams),
      saturatedFatGrams: scaled(nutrition.saturatedFatGrams),
      saltGrams: scaled(nutrition.saltGrams),
    },
    portions: food.portions.map((portion) => ({
      portionId: portion.id,
      name: portion.name,
      size: `${_formatNumber(portion.size.amount)} ${portion.size.unit}`,
    })),
    lastLogged: options.lastLogged,
  };
};

export const priceMajor = (price: FoodPrice): number =>
  price.priceMinor / (price.currency === "JPY" ? 1 : 100);

export const foodView = (options: {
  readonly food: Food;
  readonly usage: FoodEditUsage;
}): FoodView => {
  const { food, usage } = options;
  const conversion = food.massVolumeConversion;
  return {
    foodId: food.id,
    name: food.name,
    brand: food.brand ?? null,
    per: food.nutritionReference,
    nutrients: {
      energyKcal: food.energyKcal,
      proteinGrams: food.proteinGrams,
      carbsGrams: food.carbsGrams,
      fatGrams: food.fatGrams,
      fiberGrams: food.fiberGrams ?? null,
      sugarGrams: food.sugarGrams ?? null,
      saturatedFatGrams: food.saturatedFatGrams ?? null,
      saltGrams: food.saltGrams ?? null,
    },
    massOfVolume: conversion ?? null,
    portions: food.portions.map((portion) => ({
      portionId: portion.id,
      name: portion.name,
      size: portion.size,
      loggedEntries:
        usage.portions.find((candidate) => candidate.portionId === portion.id)
          ?.mealEntryCount ?? 0,
    })),
    prices: food.prices.map((price) => ({
      priceId: price.id,
      price: priceMajor(price),
      currency: price.currency,
      per: price.referenceQuantity,
      current: price.isCurrent,
    })),
    loggedEntries: usage.mealEntryCount,
  };
};
