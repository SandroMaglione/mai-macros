import { Effect, HashSet, Schema } from "effect";

import { Food, type MealEntry, NonNegativeNumber } from "../domain.ts";

export const FoodOriginBeforeOrdinaryFoods = Schema.Literals([
  "import",
  "app-default",
  "user",
]);

export type FoodOriginBeforeOrdinaryFoods =
  typeof FoodOriginBeforeOrdinaryFoods.Type;

export const NutritionCorrectionsBeforeOrdinaryFoods = Schema.Struct({
  energyKcal: Schema.optional(NonNegativeNumber),
  proteinGrams: Schema.optional(NonNegativeNumber),
  carbsGrams: Schema.optional(NonNegativeNumber),
  fatGrams: Schema.optional(NonNegativeNumber),
  fiberGrams: Schema.optional(NonNegativeNumber),
  sugarGrams: Schema.optional(NonNegativeNumber),
  saturatedFatGrams: Schema.optional(NonNegativeNumber),
  saltGrams: Schema.optional(NonNegativeNumber),
});

export class FoodBeforeOrdinaryFoods extends Schema.Class<FoodBeforeOrdinaryFoods>(
  "FoodBeforeOrdinaryFoods"
)({
  ...Food.fields,
  origin: FoodOriginBeforeOrdinaryFoods,
  nutritionCorrections: NutritionCorrectionsBeforeOrdinaryFoods.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({}))
  ),
}) {}

export const migrateFoodsToOrdinaryFoods = Effect.fn(
  "migrateFoodsToOrdinaryFoods"
)(function* ({
  foods,
  mealEntries,
}: {
  readonly foods: readonly FoodBeforeOrdinaryFoods[];
  readonly mealEntries: readonly MealEntry[];
}) {
  const usedFoodIds = HashSet.fromIterable(
    mealEntries.flatMap((mealEntry) =>
      mealEntry.kind === "catalog" ? [mealEntry.foodId] : []
    )
  );

  return yield* Effect.forEach(
    foods.filter(
      (food) =>
        food.origin !== "app-default" || HashSet.has(usedFoodIds, food.id)
    ),
    Effect.fnUntraced(function* (food) {
      const { nutritionCorrections, origin, ...encodedFood } =
        yield* Schema.encodeEffect(FoodBeforeOrdinaryFoods)(food);
      void origin;

      return yield* Schema.decodeEffect(Food)({
        ...encodedFood,
        ...nutritionCorrections,
      });
    })
  );
});
