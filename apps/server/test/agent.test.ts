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
  issueToken,
  remoteServicesFor,
} from "./harness.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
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
  it.effect("changes what the owner wrote, and imports nothing", () =>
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
        yield* recordedEvents.recordOnDay({
          input: {
            recordableEventId: swim.recordableEvent.id,
            dateKey: "2027-01-05",
          },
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

        yield* mealEntries.revise({
          input: { mealEntryId: phone.entry.id, quantity: _quantity(100) },
        });
        yield* bodyWeights.save({
          input: { dateKey: day, weightKilograms: "80" },
        });
        yield* undo((yield* latestActivity).id);
        yield* recordableEvents.archive({
          input: { recordableEventId: phone.walk.id },
        });
        yield* foods.editFoodDetails({
          input: {
            foodId: phone.rice.id,
            name: "Basmati rice",
            energyKcal: "355",
            proteinGrams: "9",
            carbsGrams: "78",
            fatGrams: "1",
          },
        });
        yield* foods.deleteUnused({ input: { foodId: phone.butter.id } });
        yield* dailyLogs.setMode({
          input: { dateKey: day, mode: "not-recorded" },
        });
        yield* _forbidden(
          bodyWeights.importBatch({ input: { text: "2026-12-01,75" } })
        );
      }).pipe(Effect.provide(remoteServicesFor(agent.token)));

      yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        const entries = yield* mealEntries.listForDay({
          input: { dateKey: day },
        });
        const phoneEntry = entries.find((entry) => entry.id === phone.entry.id);
        expect(
          phoneEntry?.kind === "catalog" && phoneEntry.quantity
        ).toMatchObject({ amount: 100 });
        const bodyWeights = yield* BodyWeights;
        expect(
          (yield* bodyWeights.findByDate({ input: { dateKey: day } }))
            ?.weightKilograms
        ).toBe(74.1);
        const dailyLogs = yield* DailyLogs;
        const opened = yield* dailyLogs.open({ input: { dateKey: day } });
        expect(opened._tag === "OpenedDay" && opened.dailyLog).toMatchObject({
          mode: "not-recorded",
        });
        const latest = yield* latestActivity;
        expect(latest.id).toBeGreaterThan(before.id);
        expect(latest.operation).toBe("DailyLogs.setMode");
      }).pipe(Effect.provide(remoteServicesFor(session)));
    }).pipe(Effect.provide(Server))
  );

  it.effect("refuses an undo that would overwrite a later change", () =>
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
