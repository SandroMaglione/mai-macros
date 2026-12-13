import { SqliteClient } from "@effect/sql-sqlite-node";
import { describe, expect, it } from "@effect/vitest";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { Backups } from "@mai/nutrition/services/backup";
import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { runSqliteMigrations } from "@mai/sqlite/migrations";
import { Effect, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import {
  TestServer,
  devLogin,
  gitHubAs,
  remoteServicesFor,
} from "./harness.ts";

const SchemaEntry = Schema.Struct({
  type: Schema.String,
  name: Schema.String,
  tbl_name: Schema.String,
  sql: Schema.NullOr(Schema.String),
});

const InspectableStub = Schema.Struct({
  schema: Schema.declare(
    (value: unknown): value is () => Promise<unknown> =>
      typeof value === "function"
  ),
});

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
  gitHub: gitHubAs(4242),
});

const nodeMigratedSchema = Effect.gen(function* () {
  yield* runSqliteMigrations;
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`
    SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
    ORDER BY type, name
  `;
  return yield* Schema.decodeUnknownEffect(Schema.Array(SchemaEntry))(rows);
}).pipe(
  Effect.provide(SqliteClient.layer({ filename: ":memory:", disableWAL: true }))
);

describe("Durable Object SQLite", () => {
  it.effect(
    "runs every migration and stores the same schema as the phone",
    () =>
      Effect.gen(function* () {
        yield* devLogin;
        const server = yield* Effect.gen(function* () {
          const server = yield* TestServer;
          const namespace = yield* Effect.promise(() =>
            server.miniflare.getDurableObjectNamespace("DATA")
          );
          const stub = yield* Schema.decodeUnknownEffect(InspectableStub)(
            namespace.getByName("owner")
          );
          const rows = yield* Effect.promise(() => stub.schema());
          return yield* Schema.decodeUnknownEffect(Schema.Array(SchemaEntry))(
            rows
          );
        });
        const phone = yield* nodeMigratedSchema;
        const serverOnly = (entry: typeof SchemaEntry.Type) =>
          entry.tbl_name.startsWith("mai_server_") ||
          entry.name.startsWith("mai_server_");
        const domainSchema = server.filter((entry) => !serverOnly(entry));
        expect(phone.length).toBeGreaterThan(10);
        expect(domainSchema).toEqual(phone);
        const onDomainTables = server.filter(
          (entry) =>
            serverOnly(entry) && !entry.tbl_name.startsWith("mai_server_")
        );
        expect(onDomainTables.length).toBeGreaterThan(0);
        onDomainTables.forEach((entry) => {
          expect(entry.type).toBe("trigger");
          expect(entry.name.startsWith("mai_server_capture_")).toBe(true);
          const body = entry.sql?.split(/\bBEGIN\b/)[1] ?? "";
          expect(body).toMatch(
            /^\s*INSERT INTO mai_server_row_changes [^;]* FROM mai_server_capture WHERE id = 1;\s*END$/
          );
        });
        expect(
          server.some((entry) => entry.name === "mai_server_credentials")
        ).toBe(true);
      }).pipe(Effect.provide(Server))
  );

  it.effect("serves every service through the client layers", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      yield* Effect.gen(function* () {
        const mealPlans = yield* MealPlans;
        const foods = yield* Foods;
        const dailyLogs = yield* DailyLogs;
        const mealEntries = yield* MealEntries;
        const nutritionReports = yield* NutritionReports;
        const bodyWeights = yield* BodyWeights;
        const bodyWeightReports = yield* BodyWeightReports;
        const backups = yield* Backups;
        const transfers = yield* FoodCatalogTransfers;
        const recordableEvents = yield* RecordableEvents;
        const recordedEvents = yield* RecordedEvents;

        const plan = yield* mealPlans.create({
          input: {
            name: "Training",
            meals: [{ name: "Breakfast" }],
            proteinTargetGrams: "150",
            carbsTargetGrams: "250",
            fatTargetGrams: "70",
          },
        });
        yield* mealPlans.setActive({ input: { planId: plan.plan.id } });
        const food = yield* foods.create({
          input: {
            name: "Oats",
            energyKcal: "389",
            proteinGrams: "17",
            carbsGrams: "66",
            fatGrams: "7",
          },
        });
        const dateKey = "2026-06-20";
        yield* dailyLogs.openOrCreate({ input: { dateKey } });
        const meal = yield* Effect.fromNullishOr(plan.plan.meals[0]);
        yield* mealEntries.create({
          input: {
            dateKey,
            mealId: meal.id,
            foodId: food.food.id,
            quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
          },
        });
        const entries = yield* mealEntries.listForDay({ input: { dateKey } });
        expect(entries).toHaveLength(1);
        const nextDateKey = "2026-06-21";
        const suggestions = yield* mealEntries.listRepeatSuggestions({
          input: { dateKey: nextDateKey, planId: plan.plan.id },
        });
        const previous = yield* Effect.fromNullishOr(suggestions[0]?.previous);
        expect(previous.dateKey).toBe(dateKey);
        const copied = yield* mealEntries.copyToMeal({
          input: {
            dateKey: nextDateKey,
            mealId: meal.id,
            mealEntryIds: previous.entries.map((entry) => entry.id),
          },
        });
        expect(copied.mealEntries).toHaveLength(1);
        const nextDay = yield* dailyLogs.open({
          input: { dateKey: nextDateKey },
        });
        expect(nextDay._tag).toBe("OpenedDay");
        const report = yield* nutritionReports.getRange({
          input: { startDateKey: dateKey, endDateKey: dateKey },
        });
        expect(report.days.length).toBeGreaterThan(0);
        yield* bodyWeights.save({
          input: { dateKey, weightKilograms: "72.4" },
        });
        const weights = yield* bodyWeightReports.getRange({
          input: { startDateKey: dateKey, endDateKey: dateKey },
        });
        expect(weights.entries).toHaveLength(1);
        const exported = yield* backups.exportToJson();
        expect(exported.backup.stores.foods.map((item) => item.name)).toContain(
          "Oats"
        );
        const catalog = yield* transfers.exportToJson();
        expect(catalog.catalog.stores.foods.length).toBeGreaterThan(0);
        const walk = yield* recordableEvents.create({
          input: { emoji: "🚶", name: "Walk" },
        });
        const recorded = yield* recordedEvents.recordNow({
          input: { recordableEventId: walk.recordableEvent.id },
        });
        const recent = yield* recordedEvents.listRecent({
          input: { limit: 5 },
        });
        expect(recent.map((event) => event.id)).toContain(
          recorded.recordedEvent.id
        );
        const missing = yield* foods
          .get({ input: { foodId: "11111111-1111-4111-8111-111111111111" } })
          .pipe(Effect.flip);
        expect(missing._tag).toBe("FoodNotFound");
      }).pipe(Effect.provide(remoteServicesFor(session)));
    }).pipe(Effect.provide(Server))
  );
});
