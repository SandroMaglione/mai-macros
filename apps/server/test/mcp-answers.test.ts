import { describe, expect, it } from "@effect/vitest";
import {
  ChangedEntry,
  DayView,
  LoggedMeal,
  LoggedTrackerEntry,
  PeriodSummaryView,
  SavedWeight,
  UndoneWrite,
  WriteToolNames,
} from "@mai/api/mcp/tools";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect, Predicate, Schema } from "effect";
import { McpClient } from "effect/ai";

import { createFood, logGrams, undo } from "./data.ts";
import {
  TestServer,
  devLogin,
  issueToken,
  ownerObject,
  remoteServicesFor,
  requestJson,
} from "./harness.ts";
import { callTool, decodeStructured, mcpClientFor } from "./mcp-client.ts";
import type { ToolCall } from "./mcp-client.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
});

const noonUtc = Date.parse("2026-12-10T12:00:00Z");

const ToolNames: readonly string[] = [
  "search_foods",
  "get_day",
  "get_period_summary",
  "list_repeatable_meals",
  "recent_activity",
  ...WriteToolNames,
];

const _setup = Effect.gen(function* () {
  const owner = yield* ownerObject;
  yield* owner.setNow(noonUtc);
  const session = yield* devLogin;
  const remote = remoteServicesFor(session);
  const { plan, lunch } = yield* Effect.gen(function* () {
    const mealPlans = yield* MealPlans;
    const created = yield* mealPlans.create({
      input: {
        name: "Steady",
        meals: [{ name: "Breakfast" }, { name: "Lunch" }, { name: "Dinner" }],
        proteinTargetGrams: "120",
        carbsTargetGrams: "22",
        fatTargetGrams: "70",
        fiberTargetGrams: "35",
        sugarTargetGrams: "40",
      },
    });
    yield* mealPlans.setActive({ input: { planId: created.plan.id } });
    const lunchMeal = created.plan.meals[1];
    if (lunchMeal === undefined) {
      return yield* Effect.die("The plan has a lunch.");
    }
    return { plan: created.plan, lunch: lunchMeal };
  }).pipe(Effect.provide(remote));
  const lentils = yield* createFood({
    name: "Red lentils",
    energyKcal: "333",
  }).pipe(Effect.provide(remote));
  yield* Effect.gen(function* () {
    const recordableEvents = yield* RecordableEvents;
    yield* recordableEvents.create({
      input: {
        emoji: "💧",
        name: "Water",
        kind: "count",
        unit: "L",
        tapAmount: 0.25,
      },
    });
  }).pipe(Effect.provide(remote));
  const agent = yield* issueToken({ session, name: "Claude", scope: "agent" });
  return { session, remote, plan, lunch, lentils, agent };
});

const _asAgent = <A, E, R>(options: {
  readonly token: string;
  readonly effect: Effect.Effect<A, E, R>;
}) =>
  options.effect.pipe(Effect.provide(mcpClientFor({ token: options.token })));

const _call = (options: Parameters<typeof callTool>[0]) =>
  callTool(options).pipe(
    Effect.tap((call) =>
      Effect.sync(() => {
        expect([
          ...[...call.text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)]
            .map((match) => match[0])
            .filter((word) => !ToolNames.includes(word)),
          ...[
            ...call.text.matchAll(/\b[A-Z][A-Za-z]+\.[a-z][A-Za-z_]*\b/g),
          ].map((match) => match[0]),
          ...[...call.text.matchAll(/\b_tag\b/g)].map((match) => match[0]),
        ]).toEqual([]);
      })
    )
  );

const _refused = (
  options: Parameters<typeof callTool>[0] & { readonly expect: RegExp }
) =>
  _call(options).pipe(
    Effect.tap((call) =>
      Effect.sync(() => {
        expect(call.isError).toBe(true);
        expect(call.text).toMatch(options.expect);
      })
    )
  );

const _decimals = (value: number) => (String(value).split(".")[1] ?? "").length;

const _numbers = (options: {
  readonly value: unknown;
  readonly path: string;
}): readonly { readonly path: string; readonly value: number }[] =>
  Predicate.isNumber(options.value)
    ? [{ path: options.path, value: options.value }]
    : globalThis.Array.isArray(options.value)
      ? options.value.flatMap((item, index) =>
          _numbers({ value: item, path: `${options.path}[${index}]` })
        )
      : Predicate.isObject(options.value)
        ? Object.entries(options.value).flatMap(([key, item]) =>
            _numbers({ value: item, path: `${options.path}.${key}` })
          )
        : [];

const _unrounded = (call: ToolCall) =>
  _numbers({ value: call.structured, path: "" }).filter(({ path, value }) =>
    /(?:Share|Litres)$/.test(path)
      ? _decimals(value) > 2
      : /energyKcal|Kcal(?:PerDay)?$|Count$|Days$|Id$/.test(path)
        ? !Number.isInteger(value)
        : _decimals(value) > 1
  );

describe("mcp tool answers", () => {
  it.effect(
    "suggests only what the connection may do when the owner undid its write",
    () =>
      Effect.gen(function* () {
        const { agent, remote, lentils } = yield* _setup;
        const weight = yield* _asAgent({
          token: agent.token,
          effect: _call({
            name: "log_weight",
            arguments: { kilograms: 70.2, idempotencyKey: "owner-undo-w1" },
          }).pipe(Effect.flatMap(decodeStructured(SavedWeight))),
        });
        yield* undo(weight.activityId).pipe(Effect.provide(remote));
        yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            const refused = yield* _refused({
              name: "undo",
              arguments: {
                activityId: weight.activityId,
                idempotencyKey: "owner-undo-w2",
              },
              expect: /already undone by the owner/,
            });
            expect(refused.text).not.toMatch(/Undo that|to redo it/);
            expect(refused.text).toMatch(/Mai app/);
            yield* _refused({
              name: "undo",
              arguments: { idempotencyKey: "owner-undo-w3" },
              expect: /already undone by the owner/,
            });
          }),
        });

        const logged = yield* _asAgent({
          token: agent.token,
          effect: _call({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: lentils.id,
                  grams: 80,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "owner-edit-l1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal))),
        });
        yield* Effect.gen(function* () {
          const mealEntries = yield* MealEntries;
          yield* mealEntries.revise({
            input: {
              mealEntryId: logged.recorded[0]?.entryId ?? "",
              quantity: {
                _tag: "MeasuredFoodQuantity",
                amount: "90",
                unit: "g",
              },
              quantityAccuracy: "measured",
            },
          });
        }).pipe(Effect.provide(remote));
        yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            const changed = yield* _refused({
              name: "undo",
              arguments: {
                activityId: logged.activityId,
                idempotencyKey: "owner-edit-l2",
              },
              expect: /owner changed the same data/,
            });
            expect(changed.text).not.toMatch(/Undo those first/);
            const ownerActivity = logged.activityId + 1;
            const notOwn = yield* _refused({
              name: "undo",
              arguments: {
                activityId: ownerActivity,
                idempotencyKey: "owner-edit-l3",
              },
              expect: /only its own writes/,
            });
            expect(notOwn.text).toMatch(/Mai app/);
          }),
        });
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("never shows a table or operation name", () =>
    Effect.gen(function* () {
      const { agent, remote, session } = yield* _setup;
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
      for (const token of [agent.token, logger.token]) {
        yield* _asAgent({
          token,
          effect: Effect.gen(function* () {
            const refused = yield* _refused({
              name: "log_weight",
              arguments: { kilograms: 90, idempotencyKey: `weight-${token}` },
              expect: /weight for 2026-12-10/,
            });
            expect(refused.text).not.toMatch(/body_weight_entries/);
            const water = yield* _call({
              name: "log_tracker",
              arguments: {
                tracker: "Water",
                amount: 0.25,
                idempotencyKey: `water-${token}`,
              },
            });
            expect(water.isError).toBe(false);
            yield* _call({
              name: "undo",
              arguments: { idempotencyKey: `undo-${token}` },
            });
            const activity = yield* _call({
              name: "recent_activity",
              arguments: {},
            });
            expect(activity.text).toMatch(/Water/);
          }),
        });
      }
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "steps back one write per undo without an id and says how to redo",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* _setup;
        yield* _asAgent({
          token: agent.token,
          effect: Effect.gen(function* () {
            const client = yield* McpClient.McpClient;
            const tools = yield* client.listTools();
            const undoTool = tools.find((tool) => tool.name === "undo");
            expect(undoTool?.description).toMatch(/steps back/);
            expect(undoTool?.description).toMatch(/redo/);

            const weight = yield* _call({
              name: "log_weight",
              arguments: { kilograms: 70.2, idempotencyKey: "step-back-w1" },
            }).pipe(Effect.flatMap(decodeStructured(SavedWeight)));
            const water = yield* _call({
              name: "log_tracker",
              arguments: {
                tracker: "Water",
                amount: 0.5,
                idempotencyKey: "step-back-w2",
              },
            }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));

            const first = yield* _call({
              name: "undo",
              arguments: { idempotencyKey: "step-back-u1" },
            }).pipe(Effect.flatMap(decodeStructured(UndoneWrite)));
            expect(first.undoneActivityId).toBe(water.activityId);
            expect(first.redid).toBe(false);
            expect(first.summary).toMatch(/Water \(0\.5 L\)/);
            expect(first.summary).toMatch(
              new RegExp(`undo with activityId ${first.activityId}`)
            );

            const second = yield* _call({
              name: "undo",
              arguments: { idempotencyKey: "step-back-u2" },
            }).pipe(Effect.flatMap(decodeStructured(UndoneWrite)));
            expect(second.undoneActivityId).toBe(weight.activityId);
            expect(second.summary).toMatch(/70\.2 kg/);

            const redo = yield* _call({
              name: "undo",
              arguments: {
                activityId: first.activityId,
                idempotencyKey: "step-back-u3",
              },
            }).pipe(Effect.flatMap(decodeStructured(UndoneWrite)));
            expect(redo.redid).toBe(true);
            expect(redo.summary).toMatch(/^Redid /);
            expect(redo.summary).toMatch(/Water \(0\.5 L\)/);
            const day = yield* callTool({
              name: "get_day",
              arguments: {},
            }).pipe(Effect.flatMap(decodeStructured(DayView)));
            expect(
              day.trackerEntries.map(({ tracker, valueText }) => [
                tracker,
                valueText,
              ])
            ).toEqual([["Water", "0.5 L"]]);
            expect(day.weightKilograms).toBeNull();
          }),
        });
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("rounds every number of the read tools", () =>
    Effect.gen(function* () {
      const { agent, remote, lunch, lentils } = yield* _setup;
      yield* Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights;
        const days = [
          "2026-12-03",
          "2026-12-04",
          "2026-12-05",
          "2026-12-06",
          "2026-12-07",
          "2026-12-08",
          "2026-12-09",
        ];
        yield* Effect.forEach(
          days,
          (dateKey, index) =>
            Effect.gen(function* () {
              yield* logGrams({
                dateKey,
                mealId: lunch.id,
                foodId: lentils.id,
                grams: 33.3 + index * 0.7,
              });
              yield* logGrams({
                dateKey,
                mealId: lunch.id,
                foodId: lentils.id,
                grams: 41.9,
                estimated: index % 2 === 0,
              });
              yield* bodyWeights.save({
                input: {
                  dateKey,
                  weightKilograms: String(72.35 - index * 0.13),
                },
              });
            }),
          { discard: true }
        );
      }).pipe(Effect.provide(remote));
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* _call({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "one-off",
                  name: "Bean salad",
                  amountDescription: "1 bowl",
                  energyKcal: 312.6,
                  carbsGrams: 51.9,
                  fiberGrams: 0.1,
                  sugarGrams: 0.2,
                  nutrientAccuracy: "estimated",
                },
              ],
              idempotencyKey: "rounding-1",
            },
          });
          const day = yield* _call({ name: "get_day", arguments: {} });
          expect(_unrounded(day)).toEqual([]);
          const carbs = (yield* decodeStructured(DayView)(day)).targets.find(
            (target) => target.nutrient === "carbsGrams"
          );
          expect(carbs?.remaining).toBe(-29.9);
          const period = yield* _call({
            name: "get_period_summary",
            arguments: { period: "last-7-days" },
          });
          expect(_unrounded(period)).toEqual([]);
          yield* decodeStructured(PeriodSummaryView)(period);
          const yesterday = yield* _call({
            name: "get_day",
            arguments: { date: "yesterday" },
          });
          expect(_unrounded(yesterday)).toEqual([]);
          const foods = yield* _call({
            name: "search_foods",
            arguments: { query: "lentils" },
          });
          expect(_unrounded(foods)).toEqual([]);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("logs water on the Water tracker in litres", () =>
    Effect.gen(function* () {
      const { agent } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const client = yield* McpClient.McpClient;
          const tools = yield* client.listTools();
          expect(tools.map((tool) => tool.name)).not.toContain("add_water");
          const described = yield* Schema.encodeUnknownEffect(
            Schema.fromJsonString(Schema.Unknown)
          )(tools.filter((tool) => tool.name === "log_tracker"));
          expect(described).toMatch(/Water, give litres/);
          expect(described).not.toMatch(/serving|glass/i);
          const logged = yield* _call({
            name: "log_tracker",
            arguments: {
              tracker: "water",
              amount: 0.75,
              idempotencyKey: "litres-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(logged.entry).toMatchObject({
            tracker: "Water",
            value: 0.75,
            valueText: "0.75 L",
          });
          const day = yield* _call({ name: "get_day", arguments: {} });
          expect(day.text).not.toMatch(/serving|glass/i);
          const activity = yield* _call({
            name: "recent_activity",
            arguments: {},
          });
          expect(activity.text).toMatch(/Water \(0\.75 L\)/);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("plans meals and tracker entries on future days, not weight", () =>
    Effect.gen(function* () {
      const { agent, lentils } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const meal = yield* _call({
            name: "log_meal",
            arguments: {
              date: "2026-12-12",
              meal: "Dinner",
              entries: [
                {
                  kind: "catalog",
                  foodId: lentils.id,
                  grams: 80,
                  amountAccuracy: "estimated",
                },
              ],
              idempotencyKey: "future-meal-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(meal.date).toBe("2026-12-12");
          const water = yield* _call({
            name: "log_tracker",
            arguments: {
              tracker: "Water",
              date: "2026-12-12",
              amount: 2,
              idempotencyKey: "future-water-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedTrackerEntry)));
          expect(water.entry.date).toBe("2026-12-12");
          const day = yield* _call({
            name: "get_day",
            arguments: { date: "2026-12-12" },
          }).pipe(Effect.flatMap(decodeStructured(DayView)));
          expect(day.trackerEntries.map(({ tracker }) => tracker)).toEqual([
            "Water",
          ]);
          expect(
            day.meals.flatMap(({ entries }) => entries).map(({ name }) => name)
          ).toEqual(["Red lentils"]);
          yield* _refused({
            name: "log_weight",
            arguments: {
              kilograms: 70,
              date: "2026-12-12",
              idempotencyKey: "future-weight-1",
            },
            expect: /only today or an earlier day/,
          });
          yield* _refused({
            name: "log_tracker",
            arguments: {
              tracker: "Water",
              date: "2028-01-01",
              amount: 1,
              idempotencyKey: "future-water-2",
            },
            expect: /more than a year ahead/,
          });
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("saves when a meal was eaten, in the owner's time zone", () =>
    Effect.gen(function* () {
      const { agent, lentils, session, remote } = yield* _setup;
      const zone = yield* requestJson({
        path: "/owner/time-zone",
        method: "PUT",
        token: session,
        body: { timeZone: "Europe/Rome" },
      });
      expect(zone.status).toBe(200);
      const lentilsEntry = {
        kind: "catalog",
        foodId: lentils.id,
        grams: 80,
        amountAccuracy: "measured",
      };
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          const now = yield* _call({
            name: "log_meal",
            arguments: {
              time: "now",
              entries: [lentilsEntry],
              idempotencyKey: "time-now-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(now.recorded.map(({ time }) => time)).toEqual(["13:00"]);
          expect(now.summary).toMatch(/eaten at 13:00/);
          const breakfast = yield* _call({
            name: "log_meal",
            arguments: {
              meal: "Breakfast",
              time: "08:15",
              entries: [lentilsEntry],
              idempotencyKey: "time-breakfast-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(breakfast.recorded[0]?.time).toBe("08:15");
          const untimed = yield* _call({
            name: "log_meal",
            arguments: {
              meal: "Dinner",
              entries: [lentilsEntry],
              idempotencyKey: "time-none-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(untimed.recorded[0]?.time).toBeNull();
          expect(untimed.summary).not.toMatch(/eaten at/);

          const untimedId = untimed.recorded[0]?.entryId ?? "";
          const timed = yield* _call({
            name: "edit_entry",
            arguments: {
              entryId: untimedId,
              time: "19:40",
              idempotencyKey: "time-edit-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(ChangedEntry)));
          expect(timed.previous?.time).toBeNull();
          expect(timed.entry.time).toBe("19:40");
          expect(timed.entry.amount).toBe("80 g");
          const cleared = yield* _call({
            name: "edit_entry",
            arguments: {
              entryId: breakfast.recorded[0]?.entryId ?? "",
              time: "unknown",
              idempotencyKey: "time-edit-2",
            },
          }).pipe(Effect.flatMap(decodeStructured(ChangedEntry)));
          expect(cleared.entry.time).toBeNull();

          const day = yield* _call({
            name: "get_day",
            arguments: {},
          }).pipe(Effect.flatMap(decodeStructured(DayView)));
          expect(
            day.meals.map(({ meal, entries }) => [
              meal,
              entries.map(({ time }) => time),
            ])
          ).toEqual([
            ["Breakfast", [null]],
            ["Lunch", ["13:00"]],
            ["Dinner", ["19:40"]],
          ]);

          const repeated = yield* _call({
            name: "repeat_meal",
            arguments: {
              fromDate: "today",
              fromMeal: "Lunch",
              date: "2026-12-11",
              idempotencyKey: "time-repeat-1",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(repeated.recorded[0]?.time).toBeNull();
          const repeatedAt = yield* _call({
            name: "repeat_meal",
            arguments: {
              fromDate: "today",
              fromMeal: "Lunch",
              date: "2026-12-11",
              meal: "Dinner",
              time: "20:30",
              idempotencyKey: "time-repeat-2",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
          expect(repeatedAt.recorded[0]?.time).toBe("20:30");

          yield* _refused({
            name: "log_meal",
            arguments: {
              date: "2026-12-11",
              meal: "Lunch",
              time: "now",
              entries: [lentilsEntry],
              idempotencyKey: "time-refused-1",
            },
            expect: /"now" is only for today/,
          });
          yield* _refused({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              time: "25:00",
              entries: [lentilsEntry],
              idempotencyKey: "time-refused-2",
            },
            expect: /is not a time/,
          });
        }),
      });
      const stored = yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        return yield* mealEntries.listForDay({
          input: { dateKey: "2026-12-10" },
        });
      }).pipe(Effect.provide(remote));
      expect(
        stored.map((entry) =>
          entry.eatenAt === undefined
            ? null
            : new Date(entry.eatenAt.epochMilliseconds).toISOString()
        )
      ).toEqual(["2026-12-10T12:00:00.000Z", null, "2026-12-10T18:40:00.000Z"]);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("gives each target its band, as the app judges it", () =>
    Effect.gen(function* () {
      const { agent } = yield* _setup;
      yield* _asAgent({
        token: agent.token,
        effect: Effect.gen(function* () {
          yield* _call({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "one-off",
                  name: "Bran porridge",
                  amountDescription: "1 big bowl",
                  energyKcal: 600,
                  proteinGrams: 20,
                  carbsGrams: 23,
                  fatGrams: 10,
                  fiberGrams: 41.2,
                  sugarGrams: 45,
                  nutrientAccuracy: "recorded",
                },
              ],
              idempotencyKey: "band-check-1",
            },
          });
          const day = yield* callTool({ name: "get_day", arguments: {} }).pipe(
            Effect.flatMap(decodeStructured(DayView))
          );
          const target = (nutrient: string) =>
            day.targets.find((item) => item.nutrient === nutrient);
          expect(target("fiberGrams")).toMatchObject({
            target: 35,
            semantics: "minimum",
            onTargetFrom: 35,
            onTargetUpTo: 38.5,
            consumed: 41.2,
            status: "above",
            outsideBy: 2.7,
          });
          expect(target("fiberGrams")?.text).toMatch(/2\.7 g over 38\.5 g/);
          expect(target("sugarGrams")).toMatchObject({
            target: 40,
            semantics: "maximum",
            onTargetFrom: null,
            onTargetUpTo: 40,
            status: "above",
            outsideBy: 5,
          });
          expect(target("carbsGrams")).toMatchObject({
            status: "inside",
            outsideBy: null,
            onTargetUpTo: 24.2,
          });
          expect(target("proteinGrams")).toMatchObject({
            status: "below",
            outsideBy: 100,
          });
          expect(target("proteinGrams")?.text).toMatch(/100 g to go/);
        }),
      });
    }).pipe(Effect.scoped, Effect.provide(Server))
  );
});
