import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    DELETE FROM food_portions
    WHERE food_id IN (
      SELECT id FROM foods
      WHERE origin = 'app-default'
        AND NOT EXISTS (SELECT 1 FROM meal_entries WHERE meal_entries.food_id = foods.id)
    )
  `;
  yield* sql`
    DELETE FROM food_prices
    WHERE food_id IN (
      SELECT id FROM foods
      WHERE origin = 'app-default'
        AND NOT EXISTS (SELECT 1 FROM meal_entries WHERE meal_entries.food_id = foods.id)
    )
  `;
  yield* sql`
    DELETE FROM foods
    WHERE origin = 'app-default'
      AND NOT EXISTS (SELECT 1 FROM meal_entries WHERE meal_entries.food_id = foods.id)
  `;
  yield* sql`
    UPDATE foods SET
      energy_kcal_per_100g = COALESCE(energy_kcal_override, energy_kcal_per_100g),
      protein_grams_per_100g = COALESCE(protein_grams_override, protein_grams_per_100g),
      carbs_grams_per_100g = COALESCE(carbs_grams_override, carbs_grams_per_100g),
      fat_grams_per_100g = COALESCE(fat_grams_override, fat_grams_per_100g),
      fiber_grams_per_100g = COALESCE(fiber_grams_override, fiber_grams_per_100g),
      sugar_grams_per_100g = COALESCE(sugar_grams_override, sugar_grams_per_100g),
      saturated_fat_grams_per_100g = COALESCE(saturated_fat_grams_override, saturated_fat_grams_per_100g),
      salt_grams_per_100g = COALESCE(salt_grams_override, salt_grams_per_100g)
  `;
  yield* sql`ALTER TABLE foods DROP COLUMN energy_kcal_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN protein_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN carbs_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN fat_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN fiber_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN sugar_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN saturated_fat_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN salt_grams_override`;
  yield* sql`ALTER TABLE foods DROP COLUMN origin`;
});
