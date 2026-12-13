import { describe, expect, it } from "@effect/vitest";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { Forbidden } from "@mai/api/errors";
import { Effect, Predicate } from "effect";

import {
  createFood,
  latestActivity,
  logGrams,
  seedPhoneData,
  setupPlan,
  undo,
} from "./data.ts";
import {
  TestServer,
  devLogin,
  gitHubAs,
  issueToken,
  remoteServicesFor,
} from "./harness.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
  gitHub: gitHubAs(4242),
});

const day = "2026-12-10";

const _quantity = (grams: number) => ({
  _tag: "MeasuredFoodQuantity" as const,
  amount: String(grams),
  unit: "g" as const,
});

const _forbidden = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => {
      const cause =
        !(error instanceof Forbidden) && Predicate.hasProperty(error, "cause")
          ? error.cause
          : error;
      expect(cause).toBeInstanceOf(Forbidden);
      return cause;
    })
  );

describe("agent scope", () => {
  it.effect("adds, and changes only what it wrote", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const phone = yield* seedPhoneData(day).pipe(
        Effect.provide(remoteServicesFor(session))
      );
      const agent = yield* issueToken({
        session,
        name: "Claude",
        scope: "agent",
      });
      const before = yield* latestActivity.pipe(
        Effect.provide(remoteServicesFor(session))
      );

      yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        const foods = yield* Foods;
        const bodyWeights = yield* BodyWeights;
        const dailyLogs = yield* DailyLogs;
        const recordedEvents = yield* RecordedEvents;
        const recordableEvents = yield* RecordableEvents;

        const yogurt = yield* createFood({
          name: "Yogurt greco 0%",
          energyKcal: "57",
        });
        expect((yield* latestActivity).actor).toEqual({
          _tag: "Token",
          credentialId: agent.credential.id,
          name: "Claude",
          scope: "agent",
        });
        const own = yield* logGrams({
          dateKey: day,
          mealId: phone.lunch.id,
          foodId: yogurt.id,
          grams: 150,
        });
        yield* logGrams({
          dateKey: day,
          mealId: phone.lunch.id,
          foodId: phone.rice.id,
          grams: 40,
        });
        yield* bodyWeights.save({
          input: { dateKey: "2026-12-11", weightKilograms: "74" },
        });
        yield* recordedEvents.recordOnPastDay({
          input: { recordableEventId: phone.walk.id, dateKey: day },
        });
        const swim = yield* recordableEvents.create({
          input: { emoji: "🏊", name: "Swim" },
        });
        yield* dailyLogs.setWaterServings({
          input: { dateKey: day, waterServings: 4 },
        });

        yield* mealEntries.revise({
          input: { mealEntryId: own.id, quantity: _quantity(170) },
        });
        yield* undo((yield* latestActivity).id);
        yield* bodyWeights.save({
          input: { dateKey: "2026-12-11", weightKilograms: "73.8" },
        });
        yield* bodyWeights.delete({ input: { dateKey: "2026-12-11" } });
        yield* recordableEvents.update({
          input: {
            recordableEventId: swim.recordableEvent.id,
            emoji: "🏊",
            name: "Swim (pool)",
            position: swim.recordableEvent.position,
          },
        });
        yield* foods.addFoodPortion({
          input: {
            foodId: yogurt.id,
            name: "Pot",
            size: { amount: "170", unit: "g" },
          },
        });
        yield* mealEntries.delete({ input: { mealEntryId: own.id } });

        yield* _forbidden(
          mealEntries.revise({
            input: { mealEntryId: phone.entry.id, quantity: _quantity(100) },
          })
        );
        yield* _forbidden(
          mealEntries.delete({ input: { mealEntryId: phone.entry.id } })
        );
        yield* _forbidden(
          bodyWeights.save({ input: { dateKey: day, weightKilograms: "80" } })
        );
        yield* _forbidden(bodyWeights.delete({ input: { dateKey: day } }));
        yield* _forbidden(
          dailyLogs.setWaterServings({
            input: { dateKey: day, waterServings: 1 },
          })
        );
        yield* _forbidden(
          recordableEvents.update({
            input: {
              recordableEventId: phone.walk.id,
              emoji: "🚶",
              name: "Stroll",
              position: phone.walk.position,
            },
          })
        );
        yield* _forbidden(
          recordableEvents.archive({
            input: { recordableEventId: phone.walk.id },
          })
        );
        yield* _forbidden(
          foods.addFoodPortion({
            input: {
              foodId: phone.rice.id,
              name: "Cup",
              size: { amount: "180", unit: "g" },
            },
          })
        );
        yield* _forbidden(
          foods.deleteUnused({ input: { foodId: phone.butter.id } })
        );

        const scoped = yield* _forbidden(
          foods.editFoodDetails({
            input: {
              foodId: yogurt.id,
              name: "Yogurt",
              energyKcal: "60",
              proteinGrams: "10",
              carbsGrams: "4",
              fatGrams: "0",
            },
          })
        );
        expect(scoped).toMatchObject({ requiredScope: "log" });
        const portions = (yield* foods.get({ input: { foodId: yogurt.id } }))
          .portions;
        const [pot] = portions;
        if (pot === undefined) {
          return yield* Effect.die("The portion was added.");
        }
        yield* _forbidden(
          foods.editFoodPortionEverywhere({
            input: {
              foodId: yogurt.id,
              portionId: pot.id,
              name: "Pot",
              size: { amount: "125", unit: "g" },
            },
          })
        );
        yield* _forbidden(
          dailyLogs.setMode({ input: { dateKey: day, mode: "fasting" } })
        );
        yield* _forbidden(dailyLogs.remove({ input: { dateKey: day } }));
        yield* _forbidden(
          bodyWeights.importBatch({ input: { text: "2026-12-01,75" } })
        );

        const notOwn = yield* undo(phone.entryActivity.id).pipe(Effect.flip);
        expect(notOwn).toMatchObject({
          _tag: "UndoRefused",
          reason: "not-own-write",
        });
      }).pipe(Effect.provide(remoteServicesFor(agent.token)));

      yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        const entries = yield* mealEntries.listForDay({
          input: { dateKey: day },
        });
        const phoneEntry = entries.find((entry) => entry.id === phone.entry.id);
        expect(
          phoneEntry?.kind === "catalog" && phoneEntry.quantity
        ).toMatchObject({ amount: 80 });
        const bodyWeights = yield* BodyWeights;
        expect(
          (yield* bodyWeights.findByDate({ input: { dateKey: day } }))
            ?.weightKilograms
        ).toBe(74.1);
        const dailyLogs = yield* DailyLogs;
        const opened = yield* dailyLogs.open({ input: { dateKey: day } });
        expect(opened._tag === "OpenedDay" && opened.dailyLog).toMatchObject({
          waterServings: 4,
          mode: "eating",
        });
        const latest = yield* latestActivity;
        expect(latest.id).toBeGreaterThan(before.id);
        expect(latest.operation).toBe("MealEntries.delete");
      }).pipe(Effect.provide(remoteServicesFor(session)));
    }).pipe(Effect.provide(Server))
  );

  it.effect("loses a row once someone else changes it", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const agent = yield* issueToken({
        session,
        name: "Claude",
        scope: "agent",
      });
      const { lunch } = yield* setupPlan.pipe(
        Effect.provide(remoteServicesFor(session))
      );
      const entry = yield* Effect.gen(function* () {
        const food = yield* createFood({ name: "Bread", energyKcal: "250" });
        return yield* logGrams({
          dateKey: day,
          mealId: lunch.id,
          foodId: food.id,
          grams: 50,
        });
      }).pipe(Effect.provide(remoteServicesFor(agent.token)));
      const agentWrite = yield* latestActivity.pipe(
        Effect.provide(remoteServicesFor(agent.token))
      );

      yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        yield* mealEntries.revise({
          input: { mealEntryId: entry.id, quantity: _quantity(60) },
        });
      }).pipe(Effect.provide(remoteServicesFor(session)));

      yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        yield* _forbidden(
          mealEntries.revise({
            input: { mealEntryId: entry.id, quantity: _quantity(70) },
          })
        );
        const refused = yield* undo(agentWrite.id).pipe(Effect.flip);
        expect(refused).toMatchObject({ reason: "changed-since" });
      }).pipe(Effect.provide(remoteServicesFor(agent.token)));
    }).pipe(Effect.provide(Server))
  );

  it.effect("a read token cannot add", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const reader = yield* issueToken({
        session,
        name: "Reader",
        scope: "read",
      });
      const error = yield* _forbidden(
        createFood({ name: "Apple", energyKcal: "52" }).pipe(
          Effect.provide(remoteServicesFor(reader.token))
        )
      );
      expect(error).toMatchObject({ requiredScope: "agent" });
    }).pipe(Effect.provide(Server))
  );
});
