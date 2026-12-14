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

export function mealEntryLines({
  foods,
  mealEntries,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
}) {
  return [...mealEntries]
    .sort(
      (left, right) =>
        left.createdAt.epochMilliseconds - right.createdAt.epochMilliseconds
    )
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
        energy:
          energy._tag === "Unknown"
            ? "—"
            : `${energy._tag === "Estimated" ? "≈ " : ""}${formatNumber({ maximumFractionDigits: 0, value: energy.value })}`,
        id: mealEntry.id,
        name:
          mealEntry.kind === "one-off"
            ? mealEntry.name
            : (food?.name ?? "Unknown food"),
      };
    });
}
