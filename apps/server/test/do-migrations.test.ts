import { describe, expect, it } from "@effect/vitest";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Effect, Schema } from "effect";

import {
  TestServer,
  devLogin,
  ownerObject,
  remoteServicesFor,
} from "./harness.ts";

const SqlStub = Schema.Struct({
  runSql: Schema.declare(
    (
      value: unknown
    ): value is (statement: string) => Promise<readonly unknown[]> =>
      typeof value === "function"
  ),
});

const Server = TestServer.layer({ stage: "test", devLogin: true });

describe("migrations 14 to 16 on the Durable Object", () => {
  it.effect(
    "moves water servings into Water tracker entries and keeps the old column",
    () =>
      Effect.gen(function* () {
        const session = yield* devLogin;
        yield* Effect.gen(function* () {
          const plans = yield* MealPlans;
          const plan = yield* plans.create({
            input: {
              name: "Training",
              meals: [{ name: "Breakfast" }],
              proteinTargetGrams: "150",
              carbsTargetGrams: "250",
              fatTargetGrams: "70",
            },
          });
          yield* plans.setActive({ input: { planId: plan.plan.id } });
          const logs = yield* DailyLogs;
          yield* logs.openOrCreate({ input: { dateKey: "2026-06-20" } });
          yield* logs.openOrCreate({ input: { dateKey: "2026-06-21" } });
        }).pipe(Effect.provide(remoteServicesFor(session)));

        const server = yield* TestServer;
        const namespace = yield* Effect.promise(() =>
          server.miniflare.getDurableObjectNamespace("DATA")
        );
        const run = (statement: string) =>
          Effect.gen(function* () {
            const stub = yield* Schema.decodeUnknownEffect(SqlStub)(
              namespace.getByName("owner")
            );
            return yield* Effect.promise(() => stub.runSql(statement));
          });
        yield* run("DELETE FROM mai_migrations WHERE migration_id >= 14");
        yield* Effect.forEach(
          ["meal_entries", "recorded_events", "recordable_events"].flatMap(
            (table) =>
              ["insert", "update", "delete"].map(
                (change) => `mai_server_capture_${table}_${change}`
              )
          ),
          (trigger) => run(`DROP TRIGGER IF EXISTS ${trigger}`)
        );
        yield* Effect.forEach(
          [
            "meal_entries DROP COLUMN time_offset_minutes",
            "meal_entries DROP COLUMN time_approximate",
            "meal_entries DROP COLUMN day_period",
            "meal_entries DROP COLUMN eaten_at",
            "recorded_events DROP COLUMN time_offset_minutes",
            "recorded_events DROP COLUMN time_approximate",
            "recorded_events DROP COLUMN day_period",
            "recorded_events DROP COLUMN attributes",
            "recordable_events DROP COLUMN attributes",
          ],
          (change) => run(`ALTER TABLE ${change}`)
        );
        yield* run(
          "UPDATE daily_logs SET water_servings = 6 WHERE date_key = '2026-06-20'"
        );
        yield* run(
          "UPDATE daily_logs SET water_servings = 3 WHERE date_key = '2026-06-21'"
        );
        const owner = yield* ownerObject;
        expect(yield* owner.restart).toBe("restarted");

        yield* devLogin;
        const rows = yield* run(
          "SELECT date_key, value FROM recorded_events ORDER BY date_key"
        );
        expect(rows).toEqual([
          { date_key: "2026-06-20", value: 1.5 },
          { date_key: "2026-06-21", value: 0.75 },
        ]);
        expect(
          yield* run("SELECT max(migration_id) AS id FROM mai_migrations")
        ).toEqual([{ id: 16 }]);
        expect(
          yield* run(
            "SELECT name FROM sqlite_master WHERE name LIKE 'mai_server_capture_meal_entries_%' ORDER BY name"
          )
        ).toHaveLength(3);
        expect(
          yield* run(
            "SELECT count(*) AS timed FROM meal_entries WHERE eaten_at IS NULL"
          )
        ).toEqual([{ timed: 0 }]);
        expect(
          yield* run(
            "SELECT date_key, water_servings FROM daily_logs ORDER BY date_key"
          )
        ).toEqual([
          { date_key: "2026-06-20", water_servings: 6 },
          { date_key: "2026-06-21", water_servings: 3 },
        ]);
      }).pipe(Effect.provide(Server))
  );
});
