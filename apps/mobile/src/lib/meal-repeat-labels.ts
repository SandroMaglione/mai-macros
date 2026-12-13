import { Reporting, type Domain, type MealRepeats } from "@mai/nutrition";

import { shiftDateKey, todayDateKey } from "./date-keys";
import { formatDateTitle } from "./format";
import { nutrientTotalDisplay } from "./nutrient-total-display";

export function mealEntriesEnergyLabel({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  const energy = nutrientTotalDisplay({
    name: "energyKcal",
    nutrition: Reporting.calculateMealEntriesNutrientTotals({
      foods,
      mealEntries,
    }),
  });

  return `${energy.amount} kcal`;
}

export function itemCountLabel({ count }: { readonly count: number }) {
  return `${count} ${count === 1 ? "item" : "items"}`;
}

export function previousMealTitle({
  mealLabel,
  previous,
  targetDateKey,
}: {
  readonly mealLabel: string;
  readonly previous: MealRepeats.PreviousMeal;
  readonly targetDateKey: Domain.DateKey;
}) {
  const today = todayDateKey();

  return targetDateKey === today &&
    previous.dateKey === shiftDateKey({ dateKey: today, days: -1 })
    ? `Yesterday's ${mealLabel.toLowerCase()}`
    : `${mealLabel}, ${formatDateTitle({ dateKey: previous.dateKey })}`;
}

export function usualMealTitle({ mealLabel }: { readonly mealLabel: string }) {
  return `Usual ${mealLabel.toLowerCase()}`;
}

export function usualMealFrequency({
  usual,
}: {
  readonly usual: MealRepeats.UsualMeal;
}) {
  return `${usual.matchingDays} of the last ${usual.windowDays} days`;
}
