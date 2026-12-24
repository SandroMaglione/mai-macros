import { describe, expect, it } from "@effect/vitest";
import {
  ChangedDayStatus,
  ChangedEntry,
  ChangedFood,
  DeletedFood,
  DeletedWeight,
  FoodView,
  LoggedMeal,
  LoggedTrackerEntry,
  RemovedDay,
  SavedTracker,
  SavedWeight,
  Timeline,
  TrackerList,
} from "@mai/api/mcp/tools";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { Effect } from "effect";
import type { Schema } from "effect";

import { createFood, logGrams, setupPlan } from "./data.ts";
import {
  TestServer,
  devLogin,
  issueToken,
  ownerObject,
  remoteServicesFor,
  requestJson,
} from "./harness.ts";
import { callTool, decodeStructured, mcpClientFor } from "./mcp-client.ts";

const Server = TestServer.layer({ stage: "test", devLogin: true });

const noonUtc = Date.parse("2026-12-10T12:00:00Z");

const _setup = Effect.gen(function* () {
  const owner = yield* ownerObject;
  yield* owner.setNow(noonUtc);
  const session = yield* devLogin;
  const remote = remoteServicesFor(session);
  yield* requestJson({
    path: "/owner/time-zone",
    method: "PUT",
    token: session,
    body: { timeZone: "Europe/Rome" },
  });
  const plan = yield* setupPlan.pipe(Effect.provide(remote));
  const oats = yield* createFood({ name: "Oats", energyKcal: "370" }).pipe(
    Effect.provide(remote)
  );
  const agent = yield* issueToken({ session, name: "Claude", scope: "agent" });
  return { ...plan, oats, owner, remote, session, agent };
});

const _asAgent = <A, E, R>(options: {
  readonly token: string;
  readonly effect: Effect.Effect<A, E, R>;
}) =>
  options.effect.pipe(Effect.provide(mcpClientFor({ token: options.token })));

const _run = <S extends Schema.Top>(options: {
  readonly tool: string;
  readonly success: S;
  readonly args: Readonly<Record<string, unknown>>;
}) =>
  callTool({ name: options.tool, arguments: options.args }).pipe(
    Effect.flatMap(decodeStructured(options.success))
  );

const _refused = (options: {
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly expect: RegExp;
}) =>
  callTool({ name: options.tool, arguments: options.args }).pipe(
    Effect.tap((call) =>
      Effect.sync(() => {
        expect(call.text).toMatch(options.expect);
        expect(call.isError).toBe(true);
      })
    )
  );

const CoffeeTracker = {
  name: "Coffee",
  emoji: "☕",
  kind: "count",
  attributes: [
    { name: "Type", kind: "choice", options: ["Espresso", "Americano"] },
    { name: "Caffeinated", kind: "yes-no" },
    { name: "Strength", kind: "number", minimum: 1, maximum: 7 },
  ],
  idempotencyKey: "coffee-tracker-1",
};

describe("mcp diary tools", () => {
  it.effect("stores exact, approximate, part-of-day and unknown times", () =>
    Effect.gen(function* () {
      const { agent, oats, owner, session } = yield* _setup;
      const food = {
        kind: "catalog",
        foodId: oats.id,
        grams: 50,
        amountAccuracy: "measured",
      };
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const log = (options: {
            readonly time?: string;
            readonly key: string;
          }) =>
            _run({
              tool: "log_meal",
              success: LoggedMeal,
              args: {
                meal: "Lunch",
                entries: [food],
                idempotencyKey: options.key,
                ...(options.time === undefined ? {} : { time: options.time }),
              },
            });
          const exact = yield* log({ time: "12:40", key: "time-exact-1" });
          const about = yield* log({ time: "~13:15", key: "time-about-1" });
          const evening = yield* log({ time: "Evening", key: "time-part-1" });
          const unknown = yield* log({ key: "time-unknown-1" });
          expect(
            [exact, about, evening, unknown].map(
              (logged) => logged.recorded[0]?.time
            )
          ).toEqual(["12:40", "~13:15", "evening", null]);

          const moved = yield* _run({
            tool: "edit_entry",
            success: ChangedEntry,
            args: {
              entryId: exact.recorded[0]?.entryId,
              time: "afternoon",
              idempotencyKey: "time-edit-0001",
            },
          });
          expect(moved.entry.time).toBe("afternoon");
          yield* _refused({
            tool: "log_meal",
            args: {
              meal: "Lunch",
              entries: [food],
              time: "noonish",
              idempotencyKey: "time-refused-01",
            },
            expect: /~13:30 for about that time, morning, afternoon/,
          });
        }),
      });

      yield* requestJson({
        path: "/owner/time-zone",
        method: "PUT",
        token: session,
        body: { timeZone: "Asia/Tokyo" },
      });
      yield* owner.setNow(noonUtc);
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const timeline = yield* _run({
            tool: "get_timeline",
            success: Timeline,
            args: { startDate: "2026-12-10", endDate: "2026-12-10" },
          });
          expect(
            timeline.days.flatMap((day) => day.events).map(({ time }) => time)
          ).toEqual(["~13:15", "afternoon", "evening", null]);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("defines, checks and changes tracker attributes", () =>
    Effect.gen(function* () {
      const { agent } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const coffee = yield* _run({
            tool: "create_tracker",
            success: SavedTracker,
            args: CoffeeTracker,
          });
          expect(coffee.tracker.attributes).toEqual([
            {
              name: "Type",
              kind: "choice",
              options: ["Espresso", "Americano"],
              unit: null,
              minimum: null,
              maximum: null,
            },
            {
              name: "Caffeinated",
              kind: "yes-no",
              options: [],
              unit: null,
              minimum: null,
              maximum: null,
            },
            {
              name: "Strength",
              kind: "number",
              options: [],
              unit: null,
              minimum: 1,
              maximum: 7,
            },
          ]);
          const retried = yield* _run({
            tool: "create_tracker",
            success: SavedTracker,
            args: CoffeeTracker,
          });
          expect(retried).toMatchObject({
            replayed: true,
            activityId: coffee.activityId,
          });

          const logged = yield* _run({
            tool: "log_tracker",
            success: LoggedTrackerEntry,
            args: {
              tracker: "Coffee",
              time: "~06:15",
              attributes: [
                { name: "type", value: "espresso" },
                { name: "Caffeinated", value: false },
                { name: "Strength", value: 4.25 },
              ],
              idempotencyKey: "coffee-log-0001",
            },
          });
          expect(logged.entry).toMatchObject({
            time: "~06:15",
            attributes: [
              { name: "Type", value: "Espresso", unit: null },
              { name: "Caffeinated", value: false, unit: null },
              { name: "Strength", value: 4.25, unit: null },
            ],
          });
          yield* _refused({
            tool: "log_tracker",
            args: {
              tracker: "Coffee",
              attributes: [{ name: "Type", value: "latte" }],
              idempotencyKey: "coffee-log-0002",
            },
            expect: /Type is one of: Espresso, Americano; got "latte"/,
          });
          yield* _refused({
            tool: "log_tracker",
            args: {
              tracker: "Coffee",
              attributes: [{ name: "Caffeinated", value: "a bit" }],
              idempotencyKey: "coffee-log-0003",
            },
            expect: /Caffeinated takes true or false/,
          });
          yield* _refused({
            tool: "log_tracker",
            args: {
              tracker: "Coffee",
              attributes: [{ name: "Strength", value: 9 }],
              idempotencyKey: "coffee-log-0004",
            },
            expect: /Strength takes a number from 1 to 7; got "9"/,
          });
          yield* _refused({
            tool: "log_tracker",
            args: {
              tracker: "Coffee",
              attributes: [{ name: "Roast", value: "dark" }],
              idempotencyKey: "coffee-log-0005",
            },
            expect: /no attribute "Roast". It has: Type \(one of Espresso/,
          });

          const extended = yield* _run({
            tool: "set_tracker_attribute",
            success: SavedTracker,
            args: {
              tracker: "Coffee",
              name: "Type",
              options: ["Espresso", "Filter"],
              renameOptions: [{ from: "Espresso", to: "Short black" }],
              idempotencyKey: "coffee-attribute-1",
            },
          });
          expect(extended.tracker.attributes[0]?.options).toEqual([
            "Short black",
            "Filter",
          ]);
          yield* _refused({
            tool: "set_tracker_attribute",
            args: {
              tracker: "Coffee",
              name: "Type",
              kind: "number",
              idempotencyKey: "coffee-attribute-2",
            },
            expect: /Type keeps its kind \(choice\)/,
          });
          yield* _run({
            tool: "remove_tracker_attribute",
            success: SavedTracker,
            args: {
              tracker: "Coffee",
              name: "Strength",
              idempotencyKey: "coffee-attribute-3",
            },
          });

          const edited = yield* _run({
            tool: "edit_tracker_entry",
            success: LoggedTrackerEntry,
            args: {
              entryId: logged.entry.entryId,
              time: "morning",
              attributes: [{ name: "Caffeinated", value: null }],
              idempotencyKey: "coffee-edit-0001",
            },
          });
          expect(edited.entry).toMatchObject({
            time: "morning",
            attributes: [
              { name: "Type", value: "Short black" },
              { name: "Strength", value: 4.25 },
            ],
          });
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("edits, moves, archives and restores trackers", () =>
    Effect.gen(function* () {
      const { agent, remote } = yield* _setup;
      yield* Effect.gen(function* () {
        const trackers = yield* RecordableEvents;
        yield* trackers.create({ input: { emoji: "🚶", name: "Walk" } });
        yield* trackers.create({ input: { emoji: "🏊", name: "Swim" } });
        yield* trackers.create({ input: { emoji: "🧘", name: "Yoga" } });
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const changed = yield* _run({
            tool: "edit_tracker",
            success: SavedTracker,
            args: {
              tracker: "yoga",
              name: "Stretching",
              unit: "min",
              tapAmount: 0.25,
              position: 0,
              idempotencyKey: "tracker-edit-0001",
            },
          });
          expect(changed.tracker).toMatchObject({
            name: "Stretching",
            unit: "min",
            tapAmount: 0.25,
          });
          yield* _run({
            tool: "edit_tracker",
            success: SavedTracker,
            args: {
              tracker: "Walk",
              archived: true,
              idempotencyKey: "tracker-edit-0002",
            },
          });
          const names = (includeArchived: boolean) =>
            _run({
              tool: "list_trackers",
              success: TrackerList,
              args: { includeArchived },
            }).pipe(
              Effect.map((list) =>
                list.trackers.map(({ name, archived }) => [name, archived])
              )
            );
          expect(yield* names(false)).toEqual([
            ["Stretching", false],
            ["Swim", false],
          ]);
          expect(yield* names(true)).toContainEqual(["Walk", true]);
          yield* _run({
            tool: "edit_tracker",
            success: SavedTracker,
            args: {
              tracker: "Walk",
              archived: false,
              idempotencyKey: "tracker-edit-0003",
            },
          });
          expect(yield* names(false)).toContainEqual(["Walk", false]);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("keeps day status, food and weight consistent", () =>
    Effect.gen(function* () {
      const { agent, lunch, oats, remote } = yield* _setup;
      const entry = yield* logGrams({
        dateKey: "2026-12-10",
        mealId: lunch.id,
        foodId: oats.id,
        grams: 50,
      }).pipe(Effect.provide(remote));
      yield* Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights;
        yield* bodyWeights.save({
          input: { dateKey: "2026-12-10", weightKilograms: "71.8" },
        });
      }).pipe(Effect.provide(remote));
      const food = {
        kind: "catalog",
        foodId: oats.id,
        grams: 20,
        amountAccuracy: "measured",
      };
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* _refused({
            tool: "set_day_status",
            args: { status: "fasting", idempotencyKey: "status-key-0001" },
            expect: /2026-12-10 has food: Oats, 50 g/,
          });
          const partial = yield* _run({
            tool: "set_day_status",
            success: ChangedDayStatus,
            args: { status: "not-recorded", idempotencyKey: "status-key-0002" },
          });
          expect(partial).toMatchObject({
            status: "not-recorded",
            previousStatus: "eating",
          });
          const later = yield* _run({
            tool: "log_meal",
            success: LoggedMeal,
            args: {
              meal: "Dinner",
              entries: [food],
              idempotencyKey: "status-log-0001",
            },
          });
          expect(later.summary).toMatch(/stays out of averages/);

          const fast = yield* _run({
            tool: "set_day_status",
            success: ChangedDayStatus,
            args: {
              date: "2026-12-08",
              status: "fasting",
              idempotencyKey: "status-key-0003",
            },
          });
          expect(fast.previousStatus).toBe("no-record");
          yield* _refused({
            tool: "log_meal",
            args: {
              date: "2026-12-08",
              meal: "Lunch",
              entries: [food],
              idempotencyKey: "status-log-0002",
            },
            expect: /marked as a fasting day/,
          });
          yield* _refused({
            tool: "remove_day",
            args: { date: "today", idempotencyKey: "remove-key-0001" },
            expect: /has food entries/,
          });
          const removeArgs = {
            date: "2026-12-08",
            idempotencyKey: "remove-key-0002",
          };
          yield* _run({
            tool: "remove_day",
            success: RemovedDay,
            args: removeArgs,
          });
          const again = yield* _run({
            tool: "remove_day",
            success: RemovedDay,
            args: removeArgs,
          });
          expect(again.replayed).toBe(true);

          const deleted = yield* _run({
            tool: "delete_weight",
            success: DeletedWeight,
            args: { date: "today", idempotencyKey: "weight-delete-01" },
          });
          expect(deleted.weightKilograms).toBe(71.8);
          const ownerEntry = yield* _run({
            tool: "delete_entry",
            success: ChangedEntry,
            args: { entryId: entry.id, idempotencyKey: "entry-delete-01" },
          });
          expect(ownerEntry.entry.amount).toBe("50 g");
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("edits foods, portions and prices", () =>
    Effect.gen(function* () {
      const { agent, lunch, oats, remote } = yield* _setup;
      yield* logGrams({
        dateKey: "2026-12-10",
        mealId: lunch.id,
        foodId: oats.id,
        grams: 50,
      }).pipe(Effect.provide(remote));
      const spare = yield* createFood({
        name: "Spare",
        energyKcal: "100",
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const edited = yield* _run({
            tool: "edit_food",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              name: "Rolled oats",
              brand: "Mill",
              energyKcal: 372,
              saltGrams: 0.02,
              gramsPer100Ml: 41,
              idempotencyKey: "food-edit-0001",
            },
          });
          expect(edited.changedEntries).toBe(1);
          expect(edited.food).toMatchObject({
            name: "Rolled oats",
            brand: "Mill",
            loggedEntries: 1,
            nutrients: { energyKcal: 372, proteinGrams: 10, saltGrams: 0.02 },
            massOfVolume: {
              mass: { amount: 41, unit: "g" },
              volume: { amount: 100, unit: "ml" },
            },
          });
          yield* _refused({
            tool: "edit_food",
            args: {
              foodId: oats.id,
              energyKcal: 3700,
              idempotencyKey: "food-edit-0002",
            },
            expect: /energyKcal 3700 \(0 to 950 per 100 g\)/,
          });

          const portion = yield* _run({
            tool: "set_food_portion",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              name: "Bowl",
              amount: 62.5,
              idempotencyKey: "food-portion-01",
            },
          });
          expect(portion.food.portions).toMatchObject([
            { name: "Bowl", size: { amount: 62.5, unit: "g" } },
          ]);
          const resized = yield* _run({
            tool: "set_food_portion",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              portion: "bowl",
              amount: 70,
              idempotencyKey: "food-portion-02",
            },
          });
          expect(resized.food.portions[0]?.size.amount).toBe(70);

          const priced = yield* _run({
            tool: "set_food_price",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              price: 3.25,
              currency: "EUR",
              amount: 500,
              idempotencyKey: "food-price-0001",
            },
          });
          expect(priced.food.prices).toMatchObject([
            { price: 3.25, currency: "EUR", current: true },
          ]);
          const unpriced = yield* _run({
            tool: "remove_food_price",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              priceId: priced.food.prices[0]?.priceId,
              idempotencyKey: "food-price-0002",
            },
          });
          expect(unpriced.food.prices).toEqual([]);
          const emptied = yield* _run({
            tool: "remove_food_portion",
            success: ChangedFood,
            args: {
              foodId: oats.id,
              portion: "Bowl",
              idempotencyKey: "food-portion-03",
            },
          });
          expect(emptied.food.portions).toEqual([]);

          yield* _refused({
            tool: "delete_food",
            args: { foodId: oats.id, idempotencyKey: "food-delete-0001" },
            expect: /Diary entries use this food/,
          });
          const deleted = yield* _run({
            tool: "delete_food",
            success: DeletedFood,
            args: { foodId: spare.id, idempotencyKey: "food-delete-0002" },
          });
          expect(deleted.name).toBe("Spare");
          const activity = yield* callTool({
            name: "recent_activity",
            arguments: { limit: 2 },
          });
          expect(activity.text).toMatch(/Food deleted/);
          const kept = yield* _run({
            tool: "get_food",
            success: FoodView,
            args: { foodId: oats.id },
          });
          expect(kept.name).toBe("Rolled oats");
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("puts food, trackers and weight on one timeline", () =>
    Effect.gen(function* () {
      const { agent, lunch, oats, remote } = yield* _setup;
      yield* Effect.gen(function* () {
        const trackers = yield* RecordableEvents;
        const entries = yield* RecordedEvents;
        const walk = yield* trackers.create({
          input: { emoji: "🚶", name: "Walk" },
        });
        yield* entries.recordNow({
          input: { recordableEventId: walk.recordableEvent.id },
        });
        const travel = yield* trackers.create({
          input: { emoji: "✈️", name: "Travel", kind: "note" },
        });
        yield* entries.recordOnPastDay({
          input: {
            recordableEventId: travel.recordableEvent.id,
            dateKey: "2026-12-07",
            note: "Tokyo",
            ongoing: true,
          },
        });
        yield* logGrams({
          dateKey: "2026-12-10",
          mealId: lunch.id,
          foodId: oats.id,
          grams: 50,
        });
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* _run({
            tool: "log_weight",
            success: SavedWeight,
            args: {
              kilograms: 71.4,
              date: "yesterday",
              idempotencyKey: "timeline-w-0001",
            },
          });
          yield* _run({
            tool: "log_tracker",
            success: LoggedTrackerEntry,
            args: {
              tracker: "Walk",
              time: "09:30",
              idempotencyKey: "timeline-t-0001",
            },
          });
          yield* _run({
            tool: "log_meal",
            success: LoggedMeal,
            args: {
              meal: "Breakfast",
              time: "08:00",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 40,
                  amountAccuracy: "estimated",
                },
              ],
              idempotencyKey: "timeline-m-0001",
            },
          });
          yield* _refused({
            tool: "log_tracker",
            args: {
              tracker: "Travel",
              note: "Kyoto",
              date: "2026-12-09",
              ongoing: true,
              idempotencyKey: "timeline-t-0002",
            },
            expect: /already recorded from 2026-12-07 and still going/,
          });

          const timeline = yield* _run({
            tool: "get_timeline",
            success: Timeline,
            args: {},
          });
          expect(timeline.periods.map(({ note }) => note)).toEqual(["Tokyo"]);
          expect(
            timeline.days.map((day) => [
              day.date,
              day.status,
              day.weightKilograms,
              day.energyKcal,
              day.events.map((event) =>
                event.type === "food"
                  ? `${event.time ?? "-"} ${event.meal}`
                  : `${event.time ?? "-"} ${event.tracker}`
              ),
            ])
          ).toEqual([
            ["2026-12-09", "no-record", 71.4, null, []],
            [
              "2026-12-10",
              "eating",
              null,
              333,
              ["08:00 Breakfast", "09:30 Walk", "- Lunch", "- Walk"],
            ],
          ]);
          expect(timeline.days[1]?.nutrients).toBeUndefined();

          const detailed = yield* _run({
            tool: "get_timeline",
            success: Timeline,
            args: { nutrients: true, include: ["food"] },
          });
          expect(detailed.days[0]?.nutrients?.proteinGrams).toBe(9);
          expect(detailed.trackers).toEqual([]);

          const only = yield* _run({
            tool: "get_timeline",
            success: Timeline,
            args: { trackers: ["walk"], startDate: "2026-06-01" },
          });
          expect(only.days.flatMap(({ events }) => events)).toHaveLength(2);
          yield* _refused({
            tool: "get_timeline",
            args: { startDate: "2026-06-01" },
            expect: /With food, ask for at most 62 days/,
          });
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );
});
