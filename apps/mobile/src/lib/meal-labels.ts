import { Reporting, type Domain } from "@mai/nutrition";
import { Array } from "effect";

import { nutrientTotalDisplay } from "./nutrient-total-display";

export function mealEntriesEnergyAmount({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  return nutrientTotalDisplay({
    name: "energyKcal",
    nutrition: Reporting.calculateMealEntriesNutrientTotals({
      foods,
      mealEntries,
    }),
  }).amount;
}

export function itemCountLabel({ count }: { readonly count: number }) {
  return `${count} ${count === 1 ? "item" : "items"}`;
}

const mealFoodNameLimit = 3;

export function mealFoodNamesLabel({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  const names = [...mealEntries]
    .sort(
      (left, right) =>
        left.createdAt.epochMilliseconds - right.createdAt.epochMilliseconds
    )
    .map((mealEntry) =>
      mealEntry.kind === "one-off"
        ? mealEntry.name
        : (foods.find((food) => food.id === mealEntry.foodId)?.name ??
          "Unknown food")
    )
    .filter((name, index, all) => all.indexOf(name) === index);

  if (!Array.isReadonlyArrayNonEmpty(names)) {
    return null;
  }

  const shown = names.slice(0, mealFoodNameLimit).join(", ");

  return names.length > mealFoodNameLimit
    ? `${shown} +${names.length - mealFoodNameLimit}`
    : shown;
}
