import { Reporting, type Domain } from "@mai/nutrition";
import { formatNumber } from "./format";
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

export function mealEntriesByEnergy({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  return mealEntries
    .map((mealEntry) => {
      const food =
        mealEntry.kind === "catalog"
          ? foods.find((candidate) => candidate.id === mealEntry.foodId)
          : undefined;
      const energy = Reporting.resolveMealEntryNutrients({
        food,
        mealEntry,
      }).energyKcal;

      return {
        energy,
        energyValue: energy._tag === "Unknown" ? 0 : energy.value,
        food,
        mealEntry,
      };
    })
    .sort(
      (left, right) =>
        right.energyValue - left.energyValue ||
        left.mealEntry.createdAt.epochMilliseconds -
          right.mealEntry.createdAt.epochMilliseconds
    );
}

export function mealEntryLines({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  const entries = mealEntriesByEnergy({ foods, mealEntries });
  const total = entries.reduce((sum, entry) => sum + entry.energyValue, 0);

  return entries.map(({ energy, energyValue, food, mealEntry }) => ({
    energy:
      energy._tag === "Unknown"
        ? "—"
        : `${energy._tag === "Estimated" ? "≈ " : ""}${formatNumber({ maximumFractionDigits: 0, value: energy.value })}`,
    id: mealEntry.id,
    name:
      mealEntry.kind === "one-off"
        ? mealEntry.name
        : (food?.name ?? "Unknown food"),
    share: total > 0 ? energyValue / total : 0,
  }));
}
