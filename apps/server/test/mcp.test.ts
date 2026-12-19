import { describe, expect, it } from "@effect/vitest";
import { ActivityLog } from "@mai/api/services/activity-log";
import {
  AddedWater,
  ChangedEntry,
  CreatedFood,
  DayView,
  FoodMatch,
  LoggedMeal,
  PeriodSummaryView,
  CreatedTracker,
  LoggedTrackerEntry,
  PlanList,
  RepeatableMeals,
  SavedPlan,
  SavedWeight,
  SetDayPlanResult,
  Timeline,
  TrackerList,
  UndoneWrite,
} from "@mai/api/mcp/tools";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { Foods } from "@mai/nutrition/services/foods";
import { Effect, Queue, Schema } from "effect";
import { McpClient, McpProtocol } from "effect/ai";

import {
  createFood,
  latestActivity,
  logGrams,
  setupPlan,
  undo,
} from "./data.ts";
import {
  TestServer,
  devLogin,
  issueToken,
  ownerObject,
  remoteServicesFor,
  requestJson,
} from "./harness.ts";
import type { Response as MiniflareResponse } from "miniflare";

import {
  type McpClientProtocol,
  callTool,
  decodeStructured,
  listedTool,
  mcpClientFor,
  toolNames,
} from "./mcp-client.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
});

const noonUtc = Date.parse("2026-12-10T12:00:00Z");

const ReadToolNames = [
  "search_foods",
  "get_day",
  "get_period_summary",
  "list_repeatable_meals",
  "recent_activity",
  "list_plans",
  "list_trackers",
  "get_timeline",
];

const WriteToolNames = [
  "log_meal",
  "repeat_meal",
  "log_weight",
  "add_water",
  "create_tracker",
  "log_tracker",
  "end_tracker_period",
  "edit_tracker_entry",
  "delete_tracker_entry",
  "create_food",
  "edit_entry",
  "delete_entry",
  "create_plan",
  "edit_plan",
  "set_day_plan",
  "undo",
];

const SocketMessage = Schema.fromJsonString(
  Schema.Struct({ revision: Schema.Number })
);

const _setup = Effect.gen(function* () {
  const owner = yield* ownerObject;
  yield* owner.setNow(noonUtc);
  const session = yield* devLogin;
  const remote = remoteServicesFor(session);
  const { plan, breakfast, lunch, dinner } = yield* setupPlan.pipe(
    Effect.provide(remote)
  );
  const oats = yield* createFood({
    name: "Rolled oats",
    energyKcal: "370",
  }).pipe(Effect.provide(remote));
  const yogurt = yield* Effect.gen(function* () {
    const foods = yield* Foods;
    const created = yield* foods.create({
      input: {
        name: "Honey skyr",
        brand: "Example Dairy",
        energyKcal: "97",
        proteinGrams: "9",
        carbsGrams: "4",
        fatGrams: "5",
        portions: [{ name: "Pot", size: { amount: "150", unit: "g" } }],
      },
    });
    return created.food;
  }).pipe(Effect.provide(remote));
  const agent = yield* issueToken({ session, name: "Claude", scope: "agent" });
  const reader = yield* issueToken({
    session,
    name: "Reader",
    scope: "read",
  });
  return {
    owner,
    session,
    remote,
    plan,
    breakfast,
    lunch,
    dinner,
    oats,
    yogurt,
    agent,
    reader,
  };
});

const _asAgent = <A, E, R>(options: {
  readonly token: string;
  readonly effect: Effect.Effect<A, E, R>;
  readonly protocol?: McpClientProtocol;
}) =>
  options.effect.pipe(
    Effect.provide(
      mcpClientFor({
        token: options.token,
        ...(options.protocol === undefined
          ? {}
          : { protocol: options.protocol }),
      })
    )
  );

const _refusal = (
  options: Parameters<typeof callTool>[0] & { readonly expect: RegExp }
) =>
  callTool(options).pipe(
    Effect.tap((call) =>
      Effect.sync(() => {
        expect(call.isError).toBe(true);
        expect(call.text).toMatch(options.expect);
      })
    )
  );

const _logOats = (options: {
  readonly foodId: string;
  readonly grams: number;
  readonly key: string;
  readonly meal?: string;
  readonly date?: string;
}) =>
  callTool({
    name: "log_meal",
    arguments: {
      ...(options.meal === undefined ? {} : { meal: options.meal }),
      ...(options.date === undefined ? {} : { date: options.date }),
      entries: [
        {
          kind: "catalog",
          foodId: options.foodId,
          grams: options.grams,
          amountAccuracy: "measured",
        },
      ],
      idempotencyKey: options.key,
    },
  });

const _getDay = (date: string | undefined) =>
  callTool({
    name: "get_day",
    arguments: date === undefined ? {} : { date },
  }).pipe(Effect.flatMap(decodeStructured(DayView)));

const _rawMcp = (options: {
  readonly authorization?: string;
}): Effect.Effect<MiniflareResponse, never, TestServer> =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    return yield* server.request({
      path: "/mcp",
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(options.authorization === undefined
          ? {}
          : { authorization: options.authorization }),
      },
      body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
    });
  });

describe("mcp endpoint", () => {
  it.effect("initializes and lists every tool for an agent token", () =>
    Effect.gen(function* () {
      const { agent } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const client = yield* McpClient.McpClient;
          expect(client.serverInfo?.name).toBe("mai");
          expect(client.instructions).toMatch(/never invent/);
          const names = yield* toolNames;
          expect([...names].sort()).toEqual(
            [...ReadToolNames, ...WriteToolNames].sort()
          );
          const tools = yield* client.listTools();
          const getDay = tools.find((tool) => tool.name === "get_day");
          expect(getDay?.annotations?.readOnlyHint).toBe(true);
          expect(getDay?.annotations?.title).toBe("Get day");
          const deleteEntry = tools.find(
            (tool) => tool.name === "delete_entry"
          );
          expect(deleteEntry?.annotations?.destructiveHint).toBe(true);
          const logMeal = tools.find((tool) => tool.name === "log_meal");
          expect(logMeal?.annotations?.readOnlyHint).toBe(false);
          expect(logMeal?.annotations?.destructiveHint).toBe(false);
          expect(logMeal?.annotations?.idempotentHint).toBe(true);
          expect(logMeal?.description).toMatch(
            /Never record a guessed amount as measured/
          );
          const prompts = yield* client.listPrompts();
          expect(prompts.map((prompt) => prompt.name)).toEqual([
            "daily_review",
          ]);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("serves the stateless 2026-07-28 protocol too", () =>
    Effect.gen(function* () {
      const { agent } = yield* _setup;
      const day = yield* _asAgent({
        token: agent.token,
        protocol: McpProtocol.v2026_07_28,
        effect: _getDay(undefined),
      });
      expect(day.date).toBe("2026-12-10");
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("shows a read credential only the read tools", () =>
    Effect.gen(function* () {
      const { agent, reader, oats, lunch } = yield* _setup;
      const logMeal = yield* _asAgent({
        token: agent.token,
        effect: listedTool("log_meal"),
      });
      const names = yield* _asAgent({ token: reader.token, effect: toolNames });
      expect([...names].sort()).toEqual([...ReadToolNames].sort());
      const tool = yield* Effect.fromOption(logMeal);
      const attempt = yield* _asAgent({
        token: reader.token,
        effect: callTool({
          name: "log_meal",
          tool,
          arguments: {
            meal: lunch.name,
            entries: [
              {
                kind: "catalog",
                foodId: oats.id,
                grams: 50,
                amountAccuracy: "measured",
              },
            ],
            idempotencyKey: "reader-attempt-1",
          },
        }).pipe(Effect.flip),
      });
      expect(String(attempt)).toMatch(/not found/);
      const day = yield* _asAgent({
        token: reader.token,
        effect: _getDay(undefined),
      });
      expect(day.meals.flatMap((meal) => meal.entries)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "answers 401 with a resource metadata challenge without a valid token",
    () =>
      Effect.gen(function* () {
        const { session } = yield* _setup;
        const missing = yield* _rawMcp({});
        expect(missing.status).toBe(401);
        expect(missing.headers.get("www-authenticate")).toBe(
          'Bearer resource_metadata="http://mai.test/.well-known/oauth-protected-resource/mcp", scope="agent"'
        );
        const malformed = yield* _rawMcp({ authorization: "Bearer nonsense" });
        expect(malformed.status).toBe(401);
        expect(malformed.headers.get("www-authenticate")).toMatch(
          /^Bearer error="invalid_token"/
        );
        const unknown = yield* _rawMcp({
          authorization: `Bearer mai_0123456789abcdef0123_${"A".repeat(43)}`,
        });
        expect(unknown.status).toBe(401);
        expect(unknown.headers.get("www-authenticate")).toMatch(
          /error="invalid_token".*resource_metadata=/
        );
        const sessionCall = yield* _rawMcp({
          authorization: `Bearer ${session}`,
        });
        expect(sessionCall.status).not.toBe(401);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("runs each read tool and its main refusal", () =>
    Effect.gen(function* () {
      const { agent, oats, yogurt, lunch } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const found = yield* callTool({
            name: "search_foods",
            arguments: { query: "honey sky" },
          }).pipe(
            Effect.flatMap(
              decodeStructured(
                Schema.Struct({ foods: Schema.Array(FoodMatch) })
              )
            )
          );
          expect(found.foods[0]?.foodId).toBe(yogurt.id);
          expect(found.foods[0]?.nutrients.energyKcal).toBe(97);
          expect(found.foods[0]?.portions[0]?.name).toBe("Pot");
          yield* _refusal({
            name: "search_foods",
            arguments: { query: "  " },
            expect: /Give some words/,
          });
          const oversized = yield* callTool({
            name: "search_foods",
            arguments: { query: "honey ".repeat(2000) },
          }).pipe(
            Effect.map((call) => call.isError),
            Effect.catch(() => Effect.succeed(true))
          );
          expect(oversized).toBe(true);

          yield* _logOats({
            foodId: oats.id,
            grams: 80,
            key: "read-tools-yesterday",
            meal: "lunch",
            date: "yesterday",
          });
          const day = yield* _getDay("2026-12-09");
          expect(day.weekday).toBe("Wednesday");
          expect(day.isToday).toBe(false);
          const lunchView = day.meals.find((meal) => meal.meal === "Lunch");
          expect(lunchView?.entries[0]?.loggedByThisConnection).toBe(true);
          expect(day.totals.energyKcal).toBe(296);
          const protein = day.targets.find(
            (target) => target.nutrient === "proteinGrams"
          );
          expect(protein?.target).toBe(150);
          expect(protein?.remaining).toBe(142);
          yield* _refusal({
            name: "get_day",
            arguments: { date: "13/12/2026" },
            expect: /not a date/,
          });

          const summary = yield* callTool({
            name: "get_period_summary",
            arguments: { period: "last-7-days" },
          }).pipe(Effect.flatMap(decodeStructured(PeriodSummaryView)));
          expect(summary.endDate).toBe("2026-12-10");
          expect(summary.startDate).toBe("2026-12-04");
          expect(summary.accounting.countedDayCount).toBe(1);
          expect(summary.maintenance.estimate).toBeNull();
          expect(
            summary.maintenance.missing.map((item) => item.reason)
          ).toContain("too-few-counted-days");
          expect(summary.maintenanceExplanation).toMatch(
            /No maintenance estimate yet/
          );
          yield* _refusal({
            name: "get_period_summary",
            arguments: {
              period: "range",
              startDate: "2026-12-10",
              endDate: "2026-12-01",
            },
            expect: /is after endDate/,
          });

          const repeatable = yield* callTool({
            name: "list_repeatable_meals",
            arguments: {},
          }).pipe(Effect.flatMap(decodeStructured(RepeatableMeals)));
          const lunchSuggestion = repeatable.meals.find(
            (meal) => meal.meal === lunch.name
          );
          expect(lunchSuggestion?.previous?.date).toBe("2026-12-09");
          expect(lunchSuggestion?.previous?.items).toEqual([
            "Rolled oats, 80 g",
          ]);
          yield* _refusal({
            name: "list_repeatable_meals",
            arguments: { date: "tomorrowish" },
            expect: /not a date/,
          });

          const activity = yield* callTool({
            name: "recent_activity",
            arguments: { limit: 5 },
          });
          expect(activity.isError).toBe(false);
          expect(activity.text).toMatch(/Lunch logged/);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("logs meals and refuses what it should not record", () =>
    Effect.gen(function* () {
      const { agent, oats, yogurt } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const logged = yield* callTool({
            name: "log_meal",
            arguments: {
              meal: "Breakfast",
              entries: [
                {
                  kind: "catalog",
                  foodId: yogurt.id,
                  portion: "pot",
                  count: 1,
                  amountAccuracy: "measured",
                },
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 40,
                  amountAccuracy: "estimated",
                },
                {
                  kind: "one-off",
                  name: "Café flat white",
                  amountDescription: "1 cup",
                  energyKcal: 120,
                  proteinGrams: 7,
                  nutrientAccuracy: "estimated",
                },
              ],
              idempotencyKey: "breakfast-multi-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(logged.date).toBe("2026-12-10");
          expect(logged.meal).toBe("Breakfast");
          expect(logged.mealResolvedFrom).toBe("named");
          expect(logged.replayed).toBe(false);
          expect(logged.recorded.map((entry) => entry.amountAccuracy)).toEqual([
            "measured",
            "estimated",
            "unspecified",
          ]);
          expect(
            logged.recorded.map((entry) => entry.nutrientsEstimated)
          ).toEqual([false, true, true]);
          expect(logged.recorded[2]?.nutrients.fatGrams).toBeNull();
          expect(logged.mealTotals.energyKcal).toBe(146 + 148 + 120);
          expect(logged.dayTotals.energyKcal).toBe(414);
          expect(logged.activityId).toBeGreaterThan(0);
          expect(logged.summary).toMatch(/2 marked estimated/);

          const atNoon = yield* _logOats({
            foodId: oats.id,
            grams: 30,
            key: "time-of-day-1",
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(atNoon.meal).toBe("Lunch");
          expect(atNoon.mealResolvedFrom).toBe("time-of-day");

          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: "rolled oat",
                  grams: 30,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "unknown-food-1",
            },
            expect: new RegExp(
              `Closest matches: Rolled oats foodId ${oats.id}`
            ),
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              date: "2026-12-11",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 30,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "future-date-1",
            },
            expect: /2026-12-11 is in the future: today is 2026-12-10/,
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 15000,
                  amountAccuracy: "estimated",
                },
              ],
              idempotencyKey: "too-much-1",
            },
            expect: /at most 5000 g; got 15000/,
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 0,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "zero-grams-1",
            },
            expect: /more than 0/,
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: yogurt.id,
                  portion: "Bucket",
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "unknown-portion-1",
            },
            expect: /no portion "Bucket". Its portions are: Pot \(150 g\)/,
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Elevenses",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 20,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "unknown-meal-1",
            },
            expect:
              /no meal "Elevenses". Its meals are: Breakfast, Lunch, Dinner/,
          });
          const day = yield* _getDay(undefined);
          expect(day.meals.flatMap((meal) => meal.entries)).toHaveLength(4);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("records weight, water, events, foods and repeats", () =>
    Effect.gen(function* () {
      const { agent, oats, remote } = yield* _setup;
      yield* Effect.gen(function* () {
        const events = yield* RecordableEvents;
        yield* events.create({ input: { emoji: "🚶", name: "Walk" } });
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const weight = yield* callTool({
            name: "log_weight",
            arguments: { kilograms: 72.4, idempotencyKey: "weight-key-0001" },
          }).pipe(Effect.flatMap(decodeStructured(SavedWeight)));
          expect(weight).toMatchObject({
            date: "2026-12-10",
            weightKilograms: 72.4,
          });
          yield* _refusal({
            name: "log_weight",
            arguments: { kilograms: 720, idempotencyKey: "weight-key-0002" },
            expect: /at most 400 kg/,
          });

          yield* callTool({
            name: "add_water",
            arguments: { litres: 0.5, idempotencyKey: "water-key-0001" },
          });
          const water = yield* callTool({
            name: "add_water",
            arguments: { litres: 0.25, idempotencyKey: "water-key-0002" },
          }).pipe(Effect.flatMap(decodeStructured(AddedWater)));
          expect(water.waterLitres).toBe(0.75);
          yield* _refusal({
            name: "add_water",
            arguments: { litres: 0, idempotencyKey: "water-key-0003" },
            expect: /from 0.25 to 5, in steps of 0.25 litres/,
          });

          const walked = yield* callTool({
            name: "log_tracker",
            arguments: { tracker: "walk", idempotencyKey: "event-key-0001" },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(walked.entry.tracker).toBe("Walk");
          const walkActivity = yield* callTool({
            name: "recent_activity",
            arguments: { limit: 1 },
          });
          expect(walkActivity.text).toMatch(/Tracker entry logged/);
          expect(walkActivity.text).toMatch(/🚶 Walk/);
          yield* _refusal({
            name: "log_tracker",
            arguments: { tracker: "Swim", idempotencyKey: "event-key-0002" },
            expect: /no tracker named "Swim". Trackers: Walk/,
          });

          const created = yield* callTool({
            name: "create_food",
            arguments: {
              name: "Seed crackers",
              brand: "Example Bakery",
              energyKcal: 480,
              proteinGrams: 18,
              carbsGrams: 30,
              fatGrams: 30,
              saltGrams: 1.2,
              servingName: "Cracker",
              servingGrams: 10,
              idempotencyKey: "food-key-0001",
            },
          }).pipe(Effect.flatMap(decodeStructured(CreatedFood)));
          expect(created.food.portions[0]).toMatchObject({
            name: "Cracker",
            size: "10 g",
          });
          yield* _refusal({
            name: "create_food",
            arguments: {
              name: "seed  crackers",
              brand: "Example bakery",
              energyKcal: 470,
              proteinGrams: 18,
              carbsGrams: 30,
              fatGrams: 30,
              idempotencyKey: "food-key-0002",
            },
            expect: new RegExp(
              `already has Seed crackers \\(Example Bakery\\) foodId ${created.food.foodId}`
            ),
          });
          yield* _refusal({
            name: "create_food",
            arguments: {
              name: "Per serving mistake",
              energyKcal: 200,
              proteinGrams: 60,
              carbsGrams: 50,
              fatGrams: 10,
              idempotencyKey: "food-key-0003",
            },
            expect: /more than 100 g per 100 g/,
          });

          yield* _logOats({
            foodId: oats.id,
            grams: 70,
            key: "yesterday-dinner",
            meal: "Dinner",
            date: "yesterday",
          });
          const repeated = yield* callTool({
            name: "repeat_meal",
            arguments: {
              fromDate: "yesterday",
              fromMeal: "dinner",
              idempotencyKey: "repeat-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(repeated).toMatchObject({
            date: "2026-12-10",
            meal: "Dinner",
          });
          expect(repeated.recorded[0]?.amount).toBe("70 g");
          yield* _refusal({
            name: "repeat_meal",
            arguments: {
              fromDate: "yesterday",
              fromMeal: "Breakfast",
              idempotencyKey: "repeat-2",
            },
            expect: /Breakfast on 2026-12-09 has no entries to repeat/,
          });
          const day = yield* _getDay(undefined);
          expect(day).toMatchObject({
            weightKilograms: 72.4,
            waterLitres: 0.75,
            trackerEntries: [{ tracker: "Walk", loggedByThisConnection: true }],
          });
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("creates trackers and logs counts, scores and periods", () =>
    Effect.gen(function* () {
      const { agent, remote } = yield* _setup;
      const ownerSick = yield* Effect.gen(function* () {
        const trackers = yield* RecordableEvents;
        const entries = yield* RecordedEvents;
        const sick = yield* trackers.create({
          input: { emoji: "🤒", name: "Sick", kind: "note" },
        });
        return yield* entries.recordOnPastDay({
          input: {
            recordableEventId: sick.recordableEvent.id,
            dateKey: "2026-12-08",
            note: "Cold",
            ongoing: true,
          },
        });
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const coffee = yield* callTool({
            name: "create_tracker",
            arguments: {
              name: "Coffee",
              emoji: "☕",
              kind: "count",
              unit: "cups",
              idempotencyKey: "tracker-key-0001",
            },
          }).pipe(Effect.flatMap(decodeStructured(CreatedTracker)));
          expect(coffee.tracker).toMatchObject({
            name: "Coffee",
            kind: "count",
            unit: "cups",
          });
          yield* _refusal({
            name: "create_tracker",
            arguments: {
              name: "coffee",
              emoji: "☕",
              kind: "count",
              idempotencyKey: "tracker-key-0002",
            },
            expect: /already has the tracker Coffee/,
          });
          yield* callTool({
            name: "create_tracker",
            arguments: {
              name: "Hunger",
              emoji: "😋",
              kind: "score",
              idempotencyKey: "tracker-key-0003",
            },
          }).pipe(Effect.flatMap(decodeStructured(CreatedTracker)));
          yield* callTool({
            name: "create_tracker",
            arguments: {
              name: "Stretching",
              emoji: "🧘",
              kind: "count",
              unit: "min",
              idempotencyKey: "tracker-key-0004",
            },
          }).pipe(Effect.flatMap(decodeStructured(CreatedTracker)));

          yield* callTool({
            name: "log_tracker",
            arguments: {
              tracker: "coffee",
              amount: 2,
              idempotencyKey: "log-key-0001",
            },
          });
          const more = yield* callTool({
            name: "log_tracker",
            arguments: {
              tracker: "Coffee",
              idempotencyKey: "log-key-0002",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(more.dayText).toBe("Coffee on 2026-12-10: 3 cups");
          const stretch = yield* callTool({
            name: "log_tracker",
            arguments: {
              tracker: "Stretching",
              amount: 100,
              note: "Hips",
              date: "yesterday",
              idempotencyKey: "log-key-0003",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(stretch.entry).toMatchObject({
            date: "2026-12-09",
            valueText: "1h 40",
            note: "Hips",
          });
          yield* _refusal({
            name: "log_tracker",
            arguments: {
              tracker: "Hunger",
              idempotencyKey: "log-key-0004",
            },
            expect: /whole number from 1 to 5/,
          });
          yield* _refusal({
            name: "log_tracker",
            arguments: {
              tracker: "Hunger",
              amount: 2,
              idempotencyKey: "log-key-0005",
            },
            expect: /Hunger is a score: give score/,
          });
          const hunger = yield* callTool({
            name: "log_tracker",
            arguments: {
              tracker: "Hunger",
              score: 2,
              idempotencyKey: "log-key-0006",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(hunger.entry.valueText).toBe("2/5");
          yield* _refusal({
            name: "log_tracker",
            arguments: {
              tracker: "Coffee",
              ongoing: true,
              idempotencyKey: "log-key-0007",
            },
            expect: /only note trackers cover several days/,
          });

          const corrected = yield* callTool({
            name: "edit_tracker_entry",
            arguments: {
              entryId: hunger.entry.entryId,
              score: 3,
              note: "After a long walk",
              idempotencyKey: "edit-key-0001",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(corrected.entry).toMatchObject({
            value: 3,
            note: "After a long walk",
          });
          expect(corrected.previous?.value).toBe(2);

          yield* _refusal({
            name: "delete_tracker_entry",
            arguments: {
              entryId: ownerSick.recordedEvent.id,
              idempotencyKey: "delete-key-0001",
            },
            expect: /was not recorded by this connection/,
          });

          const trackers = yield* callTool({
            name: "list_trackers",
            arguments: {},
          }).pipe(Effect.flatMap(decodeStructured(TrackerList)));
          expect(
            trackers.trackers.find((tracker) => tracker.name === "Sick")
              ?.ongoing
          ).toMatchObject([
            { note: "Cold", date: "2026-12-08", ongoing: true },
          ]);

          const ended = yield* callTool({
            name: "end_tracker_period",
            arguments: {
              tracker: "sick",
              endDate: "yesterday",
              idempotencyKey: "end-key-0001",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(ended.entry).toMatchObject({
            ongoing: false,
            endDate: "2026-12-09",
          });
          expect(ended.summary).toMatch(/from 2026-12-08 to 2026-12-09/);

          const timeline = yield* callTool({
            name: "get_timeline",
            arguments: { startDate: "2026-12-04" },
          }).pipe(Effect.flatMap(decodeStructured(Timeline)));
          expect(timeline).toMatchObject({
            startDate: "2026-12-04",
            endDate: "2026-12-10",
          });
          expect(
            timeline.trackers.find((tracker) => tracker.tracker === "Coffee")
          ).toMatchObject({
            days: 1,
            total: 3,
            text: expect.stringMatching(/Coffee on 1 of 7 days, 3 cups in all/),
          });
          expect(
            timeline.trackers.find((tracker) => tracker.tracker === "Sick")
          ).toMatchObject({ days: 2 });
          expect(timeline.periods.map((period) => period.tracker)).toEqual([
            "Sick",
          ]);
          expect(timeline.days.map((day) => day.date)).toEqual([
            "2026-12-10",
            "2026-12-09",
          ]);

          const deleted = yield* callTool({
            name: "delete_tracker_entry",
            arguments: {
              entryId: more.entry.entryId,
              idempotencyKey: "delete-key-0002",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(deleted.dayText).toBe("Coffee on 2026-12-10: 2 cups");
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "logs, shows, edits and undoes its own entry, and is refused on the owner's",
    () =>
      Effect.gen(function* () {
        const { agent, oats, lunch, remote, session } = yield* _setup;
        const ownerEntry = yield* logGrams({
          dateKey: "2026-12-10",
          mealId: lunch.id,
          foodId: oats.id,
          grams: 50,
        }).pipe(Effect.provide(remote));
        const flow = yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            const logged = yield* _logOats({
              foodId: oats.id,
              grams: 100,
              key: "own-entry-1",
              meal: "Lunch",
            }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
            const entryId = logged.recorded[0]?.entryId ?? "";
            const seen = yield* _getDay(undefined);
            const lunchEntries =
              seen.meals.find((meal) => meal.meal === "Lunch")?.entries ?? [];
            expect(
              lunchEntries.map((entry) => [
                entry.entryId,
                entry.loggedByThisConnection,
              ])
            ).toEqual([
              [ownerEntry.id, false],
              [entryId, true],
            ]);

            const edited = yield* callTool({
              name: "edit_entry",
              arguments: {
                entryId,
                grams: 120,
                amountAccuracy: "estimated",
                idempotencyKey: "own-edit-1",
              },
            }).pipe(Effect.flatMap(decodeStructured(ChangedEntry)));
            expect(edited.entry.amount).toBe("120 g");
            expect(edited.entry.amountAccuracy).toBe("estimated");
            expect(edited.previous?.amount).toBe("100 g");
            yield* _refusal({
              name: "edit_entry",
              arguments: {
                entryId: ownerEntry.id,
                grams: 10,
                amountAccuracy: "measured",
                idempotencyKey: "owner-edit-1",
              },
              expect: /not recorded by this connection/,
            });
            yield* _refusal({
              name: "delete_entry",
              arguments: {
                entryId: ownerEntry.id,
                idempotencyKey: "owner-delete-1",
              },
              expect: /not recorded by this connection/,
            });

            const undone = yield* callTool({
              name: "undo",
              arguments: { idempotencyKey: "undo-key-0001" },
            }).pipe(Effect.flatMap(decodeStructured(UndoneWrite)));
            expect(undone.undoneActivityId).toBe(edited.activityId);
            const afterUndo = yield* _getDay(undefined);
            expect(
              afterUndo.meals
                .find((meal) => meal.meal === "Lunch")
                ?.entries.map((entry) => entry.amount)
            ).toEqual(["50 g", "100 g"]);

            const deleted = yield* callTool({
              name: "delete_entry",
              arguments: { entryId, idempotencyKey: "own-delete-1" },
            }).pipe(Effect.flatMap(decodeStructured(ChangedEntry)));
            expect(deleted.entry.entryId).toBe(entryId);
            yield* _refusal({
              name: "undo",
              arguments: {
                activityId: logged.activityId - 1,
                idempotencyKey: "undo-owner-1",
              },
              expect: /only its own writes/,
            });
            return { logged, deleted };
          }),
        });

        const history = yield* Effect.gen(function* () {
          const activity = yield* ActivityLog;
          return yield* activity.list({ input: { limit: 10 } });
        }).pipe(Effect.provide(remoteServicesFor(session)));
        const byClaude = history.entries.filter(
          (entry) =>
            entry.actor._tag === "Token" && entry.actor.name === "Claude"
        );
        expect(byClaude.map((entry) => entry.operation)).toEqual([
          "Mcp.delete_entry",
          "ActivityLog.undo",
          "Mcp.edit_entry",
          "Mcp.log_meal",
        ]);
        expect(byClaude.at(-1)?.actor).toMatchObject({
          _tag: "Token",
          credentialId: agent.credential.id,
          scope: "agent",
        });
        expect(byClaude.at(-1)?.summary._tag).toBe("MealLogged");
        expect(flow.deleted.activityId).toBe(byClaude[0]?.id);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "creates a plan, moves the owner's logged day onto it, and undoes it",
    () =>
      Effect.gen(function* () {
        const { agent, oats, breakfast, lunch, plan, remote, session } =
          yield* _setup;
        const ownerBreakfast = yield* logGrams({
          dateKey: "2026-12-10",
          mealId: breakfast.id,
          foodId: oats.id,
          grams: 40,
          estimated: true,
        }).pipe(Effect.provide(remote));
        const ownerLunch = yield* logGrams({
          dateKey: "2026-12-10",
          mealId: lunch.id,
          foodId: oats.id,
          grams: 60,
        }).pipe(Effect.provide(remote));
        const flow = yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            const before = yield* callTool({
              name: "list_plans",
              arguments: {},
            }).pipe(Effect.flatMap(decodeStructured(PlanList)));
            expect(before.plans).toEqual([
              expect.objectContaining({
                planId: plan.id,
                name: "Training",
                active: true,
                inUse: true,
                meals: ["Breakfast", "Lunch", "Dinner"],
              }),
            ]);

            const created = yield* callTool({
              name: "create_plan",
              arguments: {
                name: "Rest day",
                meals: ["Morning", "Midday", "Evening"],
                proteinTargetGrams: 140,
                carbsTargetGrams: 160,
                fatTargetGrams: 80,
                saltTargetGrams: 5,
                idempotencyKey: "create-plan-1",
              },
            }).pipe(Effect.flatMap(decodeStructured(SavedPlan)));
            expect(created.plan).toMatchObject({
              name: "Rest day",
              active: false,
              inUse: false,
              meals: ["Morning", "Midday", "Evening"],
            });
            expect(created.plan.targets).toContainEqual({
              nutrient: "saltGrams",
              target: 5,
              semantics: "maximum",
            });
            yield* _refusal({
              name: "create_plan",
              arguments: {
                name: "rest DAY",
                meals: ["Morning"],
                proteinTargetGrams: 140,
                carbsTargetGrams: 160,
                fatTargetGrams: 80,
                idempotencyKey: "create-plan-2",
              },
              expect: /already a plan called Rest day/,
            });

            yield* _refusal({
              name: "set_day_plan",
              arguments: { plan: "rest day", idempotencyKey: "set-plan-0" },
              expect: /Breakfast \(1 entry\), Lunch \(1 entry\)/,
            });
            const unchanged = yield* _getDay(undefined);
            expect(unchanged.planName).toBe("Training");

            const set = yield* callTool({
              name: "set_day_plan",
              arguments: {
                plan: "rest day",
                mealMoves: [
                  { from: "breakfast", to: "Morning" },
                  { from: "Lunch", to: "Midday" },
                ],
                idempotencyKey: "set-plan-1",
              },
            }).pipe(Effect.flatMap(decodeStructured(SetDayPlanResult)));
            expect(set).toMatchObject({
              date: "2026-12-10",
              planName: "Rest day",
              previousPlanName: "Training",
              movedEntries: 2,
              active: true,
            });
            expect(
              set.meals.map((meal) => [
                meal.meal,
                meal.entries.map((entry) => [
                  entry.entryId,
                  entry.amount,
                  entry.amountAccuracy,
                ]),
              ])
            ).toEqual([
              ["Morning", [[ownerBreakfast.id, "40 g", "estimated"]]],
              ["Midday", [[ownerLunch.id, "60 g", "measured"]]],
              ["Evening", []],
            ]);
            expect(
              set.targets.find((target) => target.nutrient === "proteinGrams")
                ?.target
            ).toBe(140);

            yield* _refusal({
              name: "edit_entry",
              arguments: {
                entryId: ownerLunch.id,
                grams: 10,
                amountAccuracy: "measured",
                idempotencyKey: "moved-edit-1",
              },
              expect: /not recorded by this connection/,
            });
            yield* _refusal({
              name: "delete_entry",
              arguments: {
                entryId: ownerLunch.id,
                idempotencyKey: "moved-delete-1",
              },
              expect: /not recorded by this connection/,
            });

            const afterSet = yield* callTool({
              name: "list_plans",
              arguments: {},
            }).pipe(Effect.flatMap(decodeStructured(PlanList)));
            expect(
              afterSet.plans.map((item) => [item.name, item.active])
            ).toEqual(
              expect.arrayContaining([
                ["Training", false],
                ["Rest day", true],
              ])
            );

            const undone = yield* callTool({
              name: "undo",
              arguments: { idempotencyKey: "undo-set-plan-1" },
            }).pipe(Effect.flatMap(decodeStructured(UndoneWrite)));
            expect(undone.undoneActivityId).toBe(set.activityId);
            const restored = yield* _getDay(undefined);
            expect(restored.planName).toBe("Training");
            expect(
              restored.meals.map((meal) => [
                meal.meal,
                meal.entries.map((entry) => entry.entryId),
              ])
            ).toEqual([
              ["Breakfast", [ownerBreakfast.id]],
              ["Lunch", [ownerLunch.id]],
              ["Dinner", []],
            ]);
            const afterUndo = yield* callTool({
              name: "list_plans",
              arguments: {},
            }).pipe(Effect.flatMap(decodeStructured(PlanList)));
            expect(
              afterUndo.plans.find((item) => item.name === "Training")?.active
            ).toBe(true);
            return { set };
          }),
        });

        const history = yield* Effect.gen(function* () {
          const activity = yield* ActivityLog;
          return yield* activity.list({ input: { limit: 10 } });
        }).pipe(Effect.provide(remoteServicesFor(session)));
        const setEntry = history.entries.find(
          (entry) => entry.id === flow.set.activityId
        );
        expect(setEntry?.operation).toBe("Mcp.set_day_plan");
        expect(setEntry?.summary._tag).toBe("DayChanged");
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "refuses to undo a plan change that would hide entries logged after it",
    () =>
      Effect.gen(function* () {
        const { agent, oats, breakfast, remote } = yield* _setup;
        yield* logGrams({
          dateKey: "2026-12-10",
          mealId: breakfast.id,
          foodId: oats.id,
          grams: 40,
        }).pipe(Effect.provide(remote));
        const set = yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            yield* callTool({
              name: "create_plan",
              arguments: {
                name: "Rest day",
                meals: ["Morning", "Midday"],
                proteinTargetGrams: 140,
                carbsTargetGrams: 160,
                fatTargetGrams: 80,
                idempotencyKey: "undo-guard-create",
              },
            }).pipe(Effect.flatMap(decodeStructured(SavedPlan)));
            return yield* callTool({
              name: "set_day_plan",
              arguments: {
                plan: "Rest day",
                mealMoves: [{ from: "Breakfast", to: "Morning" }],
                idempotencyKey: "undo-guard-set",
              },
            }).pipe(Effect.flatMap(decodeStructured(SetDayPlanResult)));
          }),
        });
        const midday = set.meals.find((meal) => meal.meal === "Midday");
        const later = yield* logGrams({
          dateKey: "2026-12-10",
          mealId: midday?.mealId ?? "",
          foodId: oats.id,
          grams: 70,
        }).pipe(Effect.provide(remote));
        const day = yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            yield* _refusal({
              name: "undo",
              arguments: {
                activityId: set.activityId,
                idempotencyKey: "undo-guard-undo",
              },
              expect: /entries logged in the meals of a plan it put on a day/,
            });
            return yield* _getDay(undefined);
          }),
        });
        expect(day.planName).toBe("Rest day");
        expect(
          day.meals.flatMap((meal) =>
            meal.entries.map((entry) => entry.entryId)
          )
        ).toContain(later.id);
        const ownerUndo = yield* undo(set.activityId).pipe(
          Effect.provide(remote),
          Effect.flip
        );
        expect(ownerUndo).toMatchObject({
          _tag: "UndoRefused",
          reason: "would-break-references",
        });
        expect(ownerUndo.message).toMatch(/Entries logged later/);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("edits plans, saving a plan in use as a new version", () =>
    Effect.gen(function* () {
      const { agent, oats, lunch, plan, remote } = yield* _setup;
      yield* logGrams({
        dateKey: "2026-12-10",
        mealId: lunch.id,
        foodId: oats.id,
        grams: 60,
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* _refusal({
            name: "edit_plan",
            arguments: {
              plan: "Training",
              proteinTargetGrams: 160,
              idempotencyKey: "edit-plan-0",
            },
            expect: /needs a new name, such as "Training 2"/,
          });
          yield* _refusal({
            name: "edit_plan",
            arguments: {
              plan: "Training",
              proteinTargetGrams: 150,
              idempotencyKey: "edit-plan-same",
            },
            expect: /would not change Training/,
          });
          const forked = yield* callTool({
            name: "edit_plan",
            arguments: {
              plan: "training",
              name: "Training 2",
              proteinTargetGrams: 160,
              fiberTargetGrams: 30,
              idempotencyKey: "edit-plan-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(SavedPlan)));
          expect(forked.previousPlanId).toBe(plan.id);
          expect(forked.plan).toMatchObject({
            name: "Training 2",
            active: true,
            inUse: false,
            meals: ["Breakfast", "Lunch", "Dinner"],
          });
          const day = yield* _getDay(undefined);
          expect(day.planName).toBe("Training");
          expect(
            day.targets.find((target) => target.nutrient === "proteinGrams")
              ?.target
          ).toBe(150);

          const edited = yield* callTool({
            name: "edit_plan",
            arguments: {
              plan: "Training 2",
              meals: ["Breakfast", "Lunch", "Snack", "Dinner"],
              fiberTargetGrams: null,
              targetSemantics: { carbsGrams: "maximum" },
              idempotencyKey: "edit-plan-2",
            },
          }).pipe(Effect.flatMap(decodeStructured(SavedPlan)));
          expect(edited.previousPlanId).toBeNull();
          expect(edited.plan.planId).toBe(forked.plan.planId);
          expect(edited.plan.meals).toEqual([
            "Breakfast",
            "Lunch",
            "Snack",
            "Dinner",
          ]);
          expect(
            edited.plan.targets.map((target) => target.nutrient)
          ).not.toContain("fiberGrams");
          expect(
            edited.plan.targets.find(
              (target) => target.nutrient === "carbsGrams"
            )?.semantics
          ).toBe("maximum");
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("holds a log token to the agent rules over MCP", () =>
    Effect.gen(function* () {
      const { oats, lunch, remote, session } = yield* _setup;
      const ownerEntry = yield* logGrams({
        dateKey: "2026-12-10",
        mealId: lunch.id,
        foodId: oats.id,
        grams: 50,
      }).pipe(Effect.provide(remote));
      const ownerActivity = yield* latestActivity.pipe(Effect.provide(remote));
      yield* Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights;
        yield* bodyWeights.save({
          input: { dateKey: "2026-12-10", weightKilograms: "71.8" },
        });
      }).pipe(Effect.provide(remote));
      const logger = yield* issueToken({
        session,
        name: "Script",
        scope: "log",
      });
      yield* _asAgent({
        token: logger.token,
        effect: Effect.gen(function* () {
          const names = yield* toolNames;
          expect(names).toContain("edit_entry");
          yield* _refusal({
            name: "edit_entry",
            arguments: {
              entryId: ownerEntry.id,
              grams: 10,
              amountAccuracy: "measured",
              idempotencyKey: "log-token-edit-1",
            },
            expect: /not recorded by this connection/,
          });
          yield* _refusal({
            name: "delete_entry",
            arguments: {
              entryId: ownerEntry.id,
              idempotencyKey: "log-token-delete-1",
            },
            expect: /not recorded by this connection/,
          });
          yield* _refusal({
            name: "undo",
            arguments: {
              activityId: ownerActivity.id,
              idempotencyKey: "log-token-undo-1",
            },
            expect: /only its own writes/,
          });
          yield* _refusal({
            name: "log_weight",
            arguments: { kilograms: 90, idempotencyKey: "log-token-weight-1" },
            expect: /already recorded a weight for 2026-12-10/,
          });
        }),
      });
      const day = yield* _asAgent({
        token: logger.token,
        effect: _getDay(undefined),
      });
      expect(day.weightKilograms).toBe(71.8);
      expect(
        day.meals.flatMap((meal) => meal.entries).map((entry) => entry.amount)
      ).toEqual(["50 g"]);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("records once for a repeated idempotency key", () =>
    Effect.gen(function* () {
      const { agent, oats } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const first = yield* _logOats({
            foodId: oats.id,
            grams: 45,
            key: "same-key-0001",
            meal: "Lunch",
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          const second = yield* _logOats({
            foodId: oats.id,
            grams: 45,
            key: "same-key-0001",
            meal: "Lunch",
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(first.replayed).toBe(false);
          expect(second.replayed).toBe(true);
          expect(second.activityId).toBe(first.activityId);
          expect(second.recorded).toEqual(first.recorded);
          yield* _refusal({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 90,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "same-key-0001",
            },
            expect: /already used for a different call/,
          });
          const day = yield* _getDay(undefined);
          expect(day.meals.flatMap((meal) => meal.entries)).toHaveLength(1);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("keeps serving a session after the object restarts", () =>
    Effect.gen(function* () {
      const { agent, owner, oats } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          expect((yield* _getDay(undefined)).date).toBe("2026-12-10");
          expect(yield* owner.restart).toBe("restarted");
          const restarted = yield* ownerObject;
          yield* restarted.setNow(noonUtc);
          const logged = yield* _logOats({
            foodId: oats.id,
            grams: 25,
            key: "after-restart-1",
            meal: "Lunch",
          });
          expect(logged.isError).toBe(false);
          expect(
            (yield* _getDay(undefined)).meals.flatMap((meal) => meal.entries)
          ).toHaveLength(1);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("resolves today and the meal from the owner's time zone", () =>
    Effect.gen(function* () {
      const { agent, oats, session, owner } = yield* _setup;
      const zone = yield* requestJson({
        path: "/owner/time-zone",
        method: "PUT",
        token: session,
        body: { timeZone: "Pacific/Auckland" },
      });
      expect(zone.status).toBe(200);
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* owner.setNow(Date.parse("2026-12-13T10:30:00Z"));
          const lateEvening = yield* _logOats({
            foodId: oats.id,
            grams: 30,
            key: "before-midnight",
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(lateEvening).toMatchObject({
            date: "2026-12-13",
            meal: "Dinner",
            mealResolvedFrom: "time-of-day",
          });
          yield* _refusal({
            name: "log_meal",
            arguments: {
              date: "2026-12-14",
              meal: "Breakfast",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 30,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "tomorrow-in-auckland",
            },
            expect:
              /today is 2026-12-13 in the owner's time zone \(Pacific\/Auckland\)/,
          });
          yield* owner.setNow(Date.parse("2026-12-13T11:30:00Z"));
          const afterMidnight = yield* _logOats({
            foodId: oats.id,
            grams: 30,
            key: "after-midnight",
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(afterMidnight).toMatchObject({
            date: "2026-12-14",
            meal: "Breakfast",
          });
          expect((yield* _getDay(undefined)).date).toBe("2026-12-14");
          expect((yield* _getDay("yesterday")).date).toBe("2026-12-13");
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("sends the new revision to the owner's socket", () =>
    Effect.gen(function* () {
      const { agent, oats, session } = yield* _setup;
      const server = yield* TestServer;
      const upgrade = yield* server.request({
        path: "/sync/socket",
        method: "GET",
        headers: { upgrade: "websocket", authorization: `Bearer ${session}` },
        body: null,
      });
      const webSocket = yield* Effect.fromNullishOr(upgrade.webSocket);
      const messages = yield* Queue.unbounded<string>();
      webSocket.addEventListener("message", (event) => {
        Queue.offerUnsafe(messages, String(event.data));
      });
      webSocket.accept();
      yield* Effect.addFinalizer(() => Effect.sync(() => webSocket.close()));
      const initial = yield* Queue.take(messages).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SocketMessage)),
        Effect.timeout("5 seconds")
      );
      yield* _asAgent({
        token: agent.token,
        effect: _logOats({
          foodId: oats.id,
          grams: 35,
          key: "socket-1",
          meal: "Lunch",
        }),
      });
      const next = yield* Queue.take(messages).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SocketMessage)),
        Effect.timeout("5 seconds")
      );
      expect(next.revision).toBe(initial.revision + 1);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );
});
