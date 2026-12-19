import { WaterTracker } from "@mai/event-tracking/domain";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import { Store } from "@mai/nutrition";
import { Effect, Layer, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { assert, describe, it } from "vitest";

import { SqliteEventTrackingStoreLayer } from "../src/layers/sqlite-event-tracking-store.ts";
import { SqliteNutritionStoreLayer } from "../src/layers/sqlite-nutrition-store.ts";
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
import migration012 from "../src/migrations/012-ordinary-foods.ts";
import migration013 from "../src/migrations/013-trackers.ts";
import { runSqliteMigrations } from "../src/migrations/index.ts";
import { TestSqliteClientLayer } from "./sqlite-test-layers.ts";

const planId = "11111111-1111-4111-8111-111111111111";
const coffeeId = "22222222-2222-4222-8222-222222222222";
const ownWaterId = "33333333-3333-4333-8333-333333333333";
const oldWaterId = "44444444-4444-4444-8444-444444444444";
const coffeeEntryId = "55555555-5555-4555-8555-555555555555";
const ownWaterEntryId = "66666666-6666-4666-8666-666666666666";

const WaterDays = [
  { dateKey: "2026-08-01", servings: 1, createdAt: 100, updatedAt: 150 },
  { dateKey: "2026-08-02", servings: 7, createdAt: 200, updatedAt: 250 },
  { dateKey: "2026-08-03", servings: 8, createdAt: 300, updatedAt: 300 },
  { dateKey: "2026-08-04", servings: 20, createdAt: 400, updatedAt: 390 },
  { dateKey: "2026-08-05", servings: 0, createdAt: 500, updatedAt: 550 },
  { dateKey: "2026-08-06", servings: null, createdAt: 600, updatedAt: 650 },
] as const;

const EmptyRequest = Schema.Struct({});

const WaterEntryRow = Schema.Struct({
  id: Schema.String,
  dateKey: Schema.String,
  value: Schema.Number,
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
});

const ServingsRow = Schema.Struct({
  dateKey: Schema.String,
  servings: Schema.NullOr(Schema.Number),
});

const _seedVersion13 = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`PRAGMA foreign_keys = ON`;
  yield* migration001;
  yield* migration002;
  yield* migration003;
  yield* migration004;
  yield* migration005;
  yield* migration006;
  yield* migration007;
  yield* migration008;
  yield* migration009;
  yield* migration010;
  yield* migration011;
  yield* migration012;
  yield* migration013;
  yield* sql`CREATE TABLE mai_migrations (migration_id integer PRIMARY KEY NOT NULL, created_at datetime NOT NULL DEFAULT current_timestamp, name VARCHAR(255) NOT NULL)`;
  yield* sql`INSERT INTO mai_migrations (migration_id, name) VALUES (1, 'initial'), (2, 'custom-plan-meals'), (3, 'body-weight-entries'), (4, 'food-measurements'), (5, 'food-prices'), (6, 'event-tracking'), (7, 'fasting-days'), (8, 'not-recorded-days'), (9, 'daily-water'), (10, 'one-off-meal-entries'), (11, 'plan-target-rules'), (12, 'ordinary-foods'), (13, 'trackers')`;
  yield* sql`INSERT INTO plans (id, name, protein_target_grams, carbs_target_grams, fat_target_grams, created_at) VALUES (${planId}, 'Travel', 150, 220, 70, 10)`;
  yield* sql`INSERT INTO plan_meals (id, plan_id, name, position, created_at) VALUES ('dinner', ${planId}, 'Dinner', 0, 11)`;
});

const _read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const waterEntries = yield* SqlSchema.findAll({
    Request: EmptyRequest,
    Result: WaterEntryRow,
    execute: () =>
      sql`SELECT id, date_key AS dateKey, value, created_at AS createdAt, updated_at AS updatedAt FROM recorded_events WHERE recordable_event_id = ${WaterTracker.id} ORDER BY date_key`,
  })({});
  const servings = yield* SqlSchema.findAll({
    Request: EmptyRequest,
    Result: ServingsRow,
    execute: () =>
      sql`SELECT date_key AS dateKey, water_servings AS servings FROM daily_logs ORDER BY date_key`,
  })({});
  const events = yield* EventTrackingStore;
  const nutrition = yield* Store.NutritionStore;
  return {
    waterEntries,
    servings,
    trackers: yield* events.listRecordableEvents,
    entries: yield* events.listRecordedEvents,
    dailyLogs: (yield* nutrition.readStores).dailyLogs,
  };
});

const _stores = Layer.mergeAll(
  SqliteNutritionStoreLayer,
  SqliteEventTrackingStoreLayer
);

describe("water tracker SQLite migration", () => {
  it("moves every day's water to the Water tracker without losing or changing anything else", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* _seedVersion13;
        yield* Effect.forEach(
          WaterDays,
          (day) =>
            sql`INSERT INTO daily_logs ${sql.insert({
              date_key: day.dateKey,
              plan_id: planId,
              mode: "eating",
              water_servings: day.servings,
              created_at: day.createdAt,
              updated_at: day.updatedAt,
            })}`,
          { discard: true }
        );
        yield* sql`INSERT INTO recordable_events (id, name, name_key, emoji, position, kind, unit, created_at, updated_at) VALUES (${coffeeId}, 'Coffee', 'coffee', '☕', 0, 'count', 'cups', 20, 20)`;
        yield* sql`INSERT INTO recordable_events (id, name, name_key, emoji, position, kind, created_at, updated_at) VALUES (${ownWaterId}, 'Water', 'water', '🥤', 1, 'count', 21, 21)`;
        yield* sql`INSERT INTO recordable_events (id, name, name_key, emoji, position, kind, created_at, updated_at) VALUES (${oldWaterId}, 'Water (old)', 'water (old)', '🫗', 2, 'count', 22, 22)`;
        yield* sql`INSERT INTO recorded_events (id, recordable_event_id, date_key, value, created_at, updated_at) VALUES (${coffeeEntryId}, ${coffeeId}, '2026-08-02', 2, 30, 30)`;
        yield* sql`INSERT INTO recorded_events (id, recordable_event_id, date_key, created_at, updated_at) VALUES (${ownWaterEntryId}, ${ownWaterId}, '2026-08-02', 31, 31)`;
        yield* runSqliteMigrations;
        const migrated = yield* _read.pipe(Effect.provide(_stores));
        yield* runSqliteMigrations;
        const restarted = yield* _read.pipe(Effect.provide(_stores));
        return { migrated, restarted };
      }).pipe(Effect.provide(TestSqliteClientLayer))
    );
    const { migrated, restarted } = result;

    assert.deepEqual(migrated.waterEntries, [
      {
        id: `${WaterTracker.entryIdPrefix}000020260801`,
        dateKey: "2026-08-01",
        value: 0.25,
        createdAt: 100,
        updatedAt: 150,
      },
      {
        id: `${WaterTracker.entryIdPrefix}000020260802`,
        dateKey: "2026-08-02",
        value: 1.75,
        createdAt: 200,
        updatedAt: 250,
      },
      {
        id: `${WaterTracker.entryIdPrefix}000020260803`,
        dateKey: "2026-08-03",
        value: 2,
        createdAt: 300,
        updatedAt: 300,
      },
      {
        id: `${WaterTracker.entryIdPrefix}000020260804`,
        dateKey: "2026-08-04",
        value: 5,
        createdAt: 400,
        updatedAt: 400,
      },
    ]);
    assert.equal(
      migrated.waterEntries.reduce((total, entry) => total + entry.value, 0),
      WaterDays.reduce((total, day) => total + (day.servings ?? 0), 0) / 4
    );
    assert.deepEqual(
      migrated.servings,
      WaterDays.map(({ dateKey, servings }) => ({ dateKey, servings }))
    );
    assert.equal(migrated.dailyLogs.length, WaterDays.length);
    assert.deepEqual(
      migrated.trackers.map((tracker) => ({
        id: `${tracker.id}`,
        name: `${tracker.name}`,
        position: Number(tracker.position),
        unit: tracker.unit === undefined ? undefined : `${tracker.unit}`,
        tapAmount:
          tracker.tapAmount === undefined
            ? undefined
            : Number(tracker.tapAmount),
      })),
      [
        {
          id: WaterTracker.id,
          name: "Water",
          position: 0,
          unit: "L",
          tapAmount: 0.25,
        },
        {
          id: coffeeId,
          name: "Coffee",
          position: 1,
          unit: "cups",
          tapAmount: undefined,
        },
        {
          id: ownWaterId,
          name: "Water (old 33333333)",
          position: 2,
          unit: undefined,
          tapAmount: undefined,
        },
        {
          id: oldWaterId,
          name: "Water (old)",
          position: 3,
          unit: undefined,
          tapAmount: undefined,
        },
      ]
    );
    assert.deepEqual(
      migrated.entries
        .filter((entry) => entry.recordableEventId !== WaterTracker.id)
        .map((entry) => `${entry.id}`)
        .sort(),
      [coffeeEntryId, ownWaterEntryId]
    );
    assert.equal(migrated.entries.length, 6);
    assert.deepEqual(restarted, migrated);
  });

  it("adds no Water tracker to a database without water", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* _seedVersion13;
        yield* sql`INSERT INTO daily_logs (date_key, plan_id, mode, water_servings, created_at, updated_at) VALUES ('2026-08-01', ${planId}, 'eating', 0, 1, 1)`;
        yield* sql`INSERT INTO recordable_events (id, name, name_key, emoji, position, kind, created_at, updated_at) VALUES (${ownWaterId}, 'Water', 'water', '🥤', 0, 'count', 21, 21)`;
        yield* runSqliteMigrations;
        return yield* _read.pipe(Effect.provide(_stores));
      }).pipe(Effect.provide(TestSqliteClientLayer))
    );

    assert.deepEqual(result.waterEntries, []);
    assert.deepEqual(
      result.trackers.map((tracker) => `${tracker.name}`),
      ["Water"]
    );
    assert.deepEqual(
      result.trackers.map((tracker) => tracker.position),
      [0]
    );
  });
});
