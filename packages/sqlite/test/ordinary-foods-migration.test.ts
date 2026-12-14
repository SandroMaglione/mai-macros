import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { Backup, Domain, Foods, Reporting, Store } from "@mai/nutrition";
import { Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import * as SqlClient from "effect/sql/SqlClient";
import { assert, describe, it } from "vitest";
import migration001 from "../src/migrations/001-initial.ts";
import migration002 from "../src/migrations/002-custom-plan-meals.ts";
import migration003 from "../src/migrations/003-body-weight-entries.ts";
import migration004 from "../src/migrations/004-food-measurements.ts";
import migration005 from "../src/migrations/005-food-prices.ts";
import migration006 from "../src/migrations/006-event-tracking.ts";
import migration007 from "../src/migrations/007-fasting-days.ts";
import migration008 from "../src/migrations/008-not-recorded-days.ts";
import migration009 from "../src/migrations/009-daily-water.ts";
import migration010 from "../src/migrations/010-one-off-meal-entries.ts";
import migration011 from "../src/migrations/011-plan-target-rules.ts";
import { runSqliteMigrations } from "../src/migrations/index.ts";
import { SqliteAppDataStoreLayer } from "../src/layers/sqlite-app-data-store.ts";
import { SqliteNutritionStoreLayer } from "../src/layers/sqlite-nutrition-store.ts";
import { SqliteEventTrackingStoreLayer } from "../src/layers/sqlite-event-tracking-store.ts";

const planId = "11111111-1111-4111-8111-111111111111";
const dateKey = "2026-09-06";
const oliveOilId = "2d36c622-32a2-4378-9c6a-1b3b586ad2e9";
const appleId = "19b02c22-7151-4f6f-a0e0-6bc1f407fb50";
const bananaId = "5dff771d-f926-42d9-95b7-c573d8ce776c";
const granolaId = "66666666-6666-4666-8666-666666666666";
const oatsId = "77777777-7777-4777-8777-777777777777";

const DayTotals = Schema.Struct({
  energyKcal: Schema.Number,
  proteinGrams: Schema.Number,
  carbsGrams: Schema.Number,
  fatGrams: Schema.Number,
  fiberGrams: Schema.Number,
});

const _assertTotals = (actual: typeof DayTotals.Type) => {
  assert.closeTo(actual.energyKcal, 393, 1e-9, "energyKcal");
  assert.closeTo(actual.proteinGrams, 5.39, 1e-9, "proteinGrams");
  assert.closeTo(actual.carbsGrams, 50.715, 1e-9, "carbsGrams");
  assert.closeTo(actual.fatGrams, 19.255, 1e-9, "fatGrams");
  assert.closeTo(actual.fiberGrams, 7.1, 1e-9, "fiberGrams");
};

const _layers = (filename: string) => {
  const sqlite = SqliteClient.layer({ filename });
  const appData = SqliteAppDataStoreLayer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(SqliteNutritionStoreLayer, SqliteEventTrackingStoreLayer)
    ),
    Layer.provideMerge(
      Layer.effectDiscard(runSqliteMigrations).pipe(Layer.provideMerge(sqlite))
    )
  );
  const services = Layer.mergeAll(Backup.Backups.layer, Foods.Foods.layer).pipe(
    Layer.provideMerge(appData),
    Layer.provide(
      Layer.succeed(SecureRandom.SecureRandom)(
        SecureRandom.make((size) => new Uint8Array(size).fill(1))
      )
    )
  );
  return { sqlite, services };
};

const _withDatabase = (
  run: (filename: string) => Effect.Effect<void, unknown>
) =>
  Effect.gen(function* () {
    const directory = yield* Effect.promise(() =>
      mkdtemp(join(tmpdir(), "mai-ordinary-foods-"))
    );
    yield* run(join(directory, "mai.sqlite")).pipe(
      Effect.ensuring(
        Effect.promise(() => rm(directory, { recursive: true, force: true }))
      )
    );
  });

const _dayTotals = Effect.gen(function* () {
  const store = yield* Store.NutritionStore;
  const foods = yield* store.listFoods;
  const mealEntries = (yield* store.readStores).mealEntries.filter(
    (entry) => entry.dateKey === dateKey
  );
  return Reporting.calculateMealEntriesNutrientTotals({ foods, mealEntries })
    .totals;
});

const _editableAndDeletable = Effect.gen(function* () {
  const foods = yield* Foods.Foods;
  for (const foodId of [oliveOilId, granolaId]) {
    const food = yield* foods.get({ input: { foodId } });
    const preview = yield* foods.previewFoodDetailsEdit({
      input: {
        foodId,
        name: `${food.name} edited`,
        energyKcal: String(food.energyKcal),
        proteinGrams: String(food.proteinGrams),
        carbsGrams: String(food.carbsGrams),
        fatGrams: String(food.fatGrams),
      },
    });
    assert.isAbove(preview.usage.mealEntryCount, 0);
  }
  yield* foods.deleteUnused({ input: { foodId: oatsId } });
  assert.deepEqual(
    (yield* foods.list()).map((food) => food.id).sort(),
    [appleId, granolaId, oliveOilId].sort()
  );
});

describe("ordinary foods", () => {
  it("starts a new database without foods", async () => {
    await Effect.runPromise(
      _withDatabase((filename) =>
        Effect.gen(function* () {
          const store = yield* Store.NutritionStore;
          assert.deepEqual(yield* store.listFoods, []);
        }).pipe(Effect.provide(_layers(filename).services))
      )
    );
  });

  it("removes unused predefined foods and keeps the numbers of every day on an old phone database", async () => {
    await Effect.runPromise(
      _withDatabase((filename) =>
        Effect.gen(function* () {
          const { services, sqlite } = _layers(filename);
          const before = yield* Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;
            yield* Effect.all([
              migration001,
              migration002,
              migration003,
              migration004,
              migration005,
              migration006,
              migration007,
              migration008,
              migration009,
              migration010,
              migration011,
            ]);
            yield* sql`CREATE TABLE mai_migrations (migration_id INTEGER PRIMARY KEY, created_at datetime NOT NULL DEFAULT current_timestamp, name TEXT NOT NULL)`;
            yield* sql`INSERT INTO mai_migrations (migration_id, name) VALUES (11, 'plan-target-rules')`;
            yield* sql`INSERT INTO plans ${sql.insert({ id: planId, name: "Existing plan", protein_target_grams: 100, carbs_target_grams: 200, fat_target_grams: 60, created_at: 101 })}`;
            yield* sql`INSERT INTO plan_meals ${sql.insert({ id: "lunch", plan_id: planId, name: "Lunch", position: 0, created_at: 102 })}`;
            yield* sql`INSERT INTO daily_logs ${sql.insert({ date_key: dateKey, plan_id: planId, mode: "eating", created_at: 103, updated_at: 104, water_servings: 0 })}`;
            yield* sql`INSERT INTO foods (id, name, origin, energy_kcal_per_100g, protein_grams_per_100g, carbs_grams_per_100g, fat_grams_per_100g, fiber_grams_per_100g, created_at, updated_at) VALUES (${granolaId}, 'Imported granola', 'import', 450, 10, 60, 18, 7, 105, 105), (${oatsId}, 'Oats', 'user', 380, 13, 60, 7, 10, 106, 106)`;
            yield* sql`UPDATE foods SET energy_kcal_override = 900, fiber_grams_override = 0 WHERE id = ${oliveOilId}`;
            yield* sql`UPDATE foods SET energy_kcal_override = 1 WHERE id = ${bananaId}`;
            yield* sql`INSERT INTO food_prices ${sql.insert({ id: "88888888-8888-4888-8888-888888888888", food_id: bananaId, price_minor: 199, currency: "EUR", reference_amount: 1, reference_unit: "kg", is_current: 1, created_at: 107, updated_at: 107 })}`;
            yield* sql`INSERT INTO food_portions ${sql.insert({ id: "99999999-9999-4999-8999-999999999999", food_id: bananaId, name: "Medium", size_amount: 120, size_unit: "g", position: 0 })}`;
            yield* sql`INSERT INTO meal_entries (id, date_key, meal_id, food_id, kind, quantity_kind, quantity_amount, quantity_unit, nutrition_multiplier, created_at, updated_at) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', ${dateKey}, 'lunch', ${oliveOilId}, 'catalog', 'measured', 10, 'g', 0.1, 108, 108), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', ${dateKey}, 'lunch', ${appleId}, 'catalog', 'measured', 150, 'g', 1.5, 109, 109), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', ${dateKey}, 'lunch', ${granolaId}, 'catalog', 'measured', 50, 'g', 0.5, 110, 110)`;
            const [foodCount] = yield* Schema.decodeUnknownEffect(
              Schema.Array(Schema.Struct({ count: Schema.Number }))
            )(
              yield* sql`SELECT COUNT(*) AS count FROM foods WHERE origin = 'app-default'`
            );
            assert.equal(foodCount?.count, 184);
            const [totals] = yield* Schema.decodeUnknownEffect(
              Schema.Array(DayTotals)
            )(
              yield* sql`
              SELECT
                SUM(COALESCE(f.energy_kcal_override, f.energy_kcal_per_100g) * e.nutrition_multiplier) AS energyKcal,
                SUM(COALESCE(f.protein_grams_override, f.protein_grams_per_100g) * e.nutrition_multiplier) AS proteinGrams,
                SUM(COALESCE(f.carbs_grams_override, f.carbs_grams_per_100g) * e.nutrition_multiplier) AS carbsGrams,
                SUM(COALESCE(f.fat_grams_override, f.fat_grams_per_100g) * e.nutrition_multiplier) AS fatGrams,
                SUM(COALESCE(f.fiber_grams_override, f.fiber_grams_per_100g) * e.nutrition_multiplier) AS fiberGrams
              FROM meal_entries e JOIN foods f ON f.id = e.food_id
              WHERE e.date_key = ${dateKey}
            `
            );
            return totals;
          }).pipe(Effect.provide(sqlite));
          assert.isDefined(before);
          if (before === undefined) return;
          _assertTotals(before);

          yield* Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;
            _assertTotals(yield* _dayTotals);
            const store = yield* Store.NutritionStore;
            const foods = yield* store.listFoods;
            assert.deepEqual(
              foods.map((food) => food.id).sort(),
              [appleId, granolaId, oatsId, oliveOilId].sort()
            );
            const oliveOil = foods.find((food) => food.id === oliveOilId);
            assert.equal(oliveOil?.energyKcal, 900);
            assert.equal(oliveOil?.fiberGrams, 0);
            assert.equal(oliveOil?.fatGrams, 100);
            assert.deepEqual(
              yield* sql`SELECT id FROM food_prices UNION ALL SELECT id FROM food_portions`,
              []
            );
            const columns = yield* Schema.decodeUnknownEffect(
              Schema.Array(Schema.Struct({ name: Schema.String }))
            )(yield* sql`SELECT name FROM pragma_table_info('foods')`);
            assert.isFalse(
              columns.some(
                ({ name }) => name === "origin" || name.endsWith("_override")
              )
            );
            assert.deepEqual(yield* sql`PRAGMA foreign_key_check`, []);
            yield* _editableAndDeletable;
          }).pipe(Effect.provide(services));
        })
      )
    );
  });

  it("imports a backup with predefined and imported foods as ordinary foods with the same day totals", async () => {
    const food = (fields: Record<string, unknown>) => ({
      nutritionReference: { amount: 100, unit: "g" },
      portions: [],
      prices: [],
      createdAt: 1,
      updatedAt: 1,
      ...fields,
    });
    const entry = ({
      id,
      foodId,
      grams,
    }: {
      readonly id: string;
      readonly foodId: string;
      readonly grams: number;
    }) => ({
      id,
      kind: "catalog",
      dateKey,
      mealId: "lunch",
      foodId,
      quantity: { _tag: "MeasuredFoodQuantity", amount: grams, unit: "g" },
      quantityAccuracy: "measured",
      nutritionMultiplier: grams / 100,
      createdAt: 2,
      updatedAt: 2,
    });
    const stores = {
      activeMealPlanSelections: [
        { id: "active-meal-plan", planId, updatedAt: 1 },
      ],
      bodyWeightEntries: [],
      dailyLogs: [
        {
          dateKey,
          planId,
          mode: "eating",
          waterServings: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      foods: [
        food({
          id: oliveOilId,
          name: "olive oil",
          category: "oil-fat",
          origin: "app-default",
          nutritionCorrections: { energyKcal: 900, fiberGrams: 0 },
          energyKcal: 884,
          proteinGrams: 0,
          carbsGrams: 0,
          fatGrams: 100,
        }),
        food({
          id: appleId,
          name: "apple",
          origin: "app-default",
          energyKcal: 52,
          proteinGrams: 0.26,
          carbsGrams: 13.81,
          fatGrams: 0.17,
          fiberGrams: 2.4,
        }),
        food({
          id: bananaId,
          name: "banana",
          origin: "app-default",
          nutritionCorrections: { energyKcal: 1 },
          energyKcal: 89,
          proteinGrams: 1.09,
          carbsGrams: 22.84,
          fatGrams: 0.33,
        }),
        food({
          id: granolaId,
          name: "Imported granola",
          origin: "import",
          energyKcal: 450,
          proteinGrams: 10,
          carbsGrams: 60,
          fatGrams: 18,
          fiberGrams: 7,
        }),
        food({
          id: oatsId,
          name: "Oats",
          origin: "user",
          energyKcal: 380,
          proteinGrams: 13,
          carbsGrams: 60,
          fatGrams: 7,
        }),
      ],
      mealEntries: [
        entry({
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
          foodId: oliveOilId,
          grams: 10,
        }),
        entry({
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
          foodId: appleId,
          grams: 150,
        }),
        entry({
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
          foodId: granolaId,
          grams: 50,
        }),
      ],
      plans: [
        {
          id: planId,
          name: "Existing plan",
          meals: [{ id: "lunch", name: "Lunch", position: 0, createdAt: 1 }],
          proteinTargetGrams: 100,
          carbsTargetGrams: 200,
          fatTargetGrams: 60,
          createdAt: 1,
        },
      ],
      recordableEvents: [],
      recordedEvents: [],
    };
    const json = Schema.encodeUnknownEffect(
      Schema.fromJsonString(Schema.Unknown)
    )({
      format: "mai.backup",
      formatVersion: 1,
      integrity: {
        counts: Object.fromEntries(
          Object.entries(stores).map(([name, rows]) => [name, rows.length])
        ),
      },
      source: { databaseName: "mai", databaseVersion: 13, exportedAt: 3 },
      stores,
    });
    await Effect.runPromise(
      _withDatabase((filename) =>
        Effect.gen(function* () {
          const backups = yield* Backup.Backups;
          const imported = yield* backups.importFromJson({
            input: { json: yield* json },
          });
          assert.equal(imported.backup.source.databaseVersion, 14);
          assert.equal(imported.backup.integrity.counts.foods, 4);
          _assertTotals(yield* _dayTotals);
          const exported = yield* backups.exportToJson();
          const exportedFoods = (yield* Schema.encodeEffect(Backup.MaiBackupV1)(
            exported.backup
          )).stores.foods;
          assert.isFalse(
            exportedFoods.some(
              (exportedFood) =>
                Object.keys(exportedFood).includes("origin") ||
                Object.keys(exportedFood).includes("nutritionCorrections")
            )
          );
          const store = yield* Store.NutritionStore;
          const [oliveOil] = yield* store.findFoodById(
            yield* Schema.decodeEffect(Domain.FoodId)(oliveOilId)
          );
          assert.equal(oliveOil?.energyKcal, 900);
          yield* _editableAndDeletable;
          yield* backups.importFromJson({ input: { json: exported.json } });
          _assertTotals(yield* _dayTotals);
        }).pipe(Effect.provide(_layers(filename).services))
      )
    );
  });
});
