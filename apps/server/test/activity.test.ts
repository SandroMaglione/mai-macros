import { describe, expect, it } from "@effect/vitest";
import { ActivityId } from "@mai/api/activity";
import { ActivityLog } from "@mai/api/services/activity-log";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { Array, Effect } from "effect";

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
const nextDay = "2026-12-11";

describe("activity log", () => {
  it.effect("records every kind of write with its caller", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const agent = yield* issueToken({
        session,
        name: "Claude",
        scope: "log",
      });

      yield* Effect.gen(function* () {
        const { lunch } = yield* setupPlan;
        expect((yield* latestActivity).summary).toEqual({
          _tag: "PlanChanged",
          name: "Training",
          change: "activated",
        });
        const rice = yield* createFood({
          name: "Riso basmati",
          energyKcal: "350",
        });
        const created = yield* latestActivity;
        expect(created.summary).toEqual({
          _tag: "FoodCreated",
          foodId: rice.id,
          name: "Riso basmati",
          brand: null,
          copiedFromFoodId: null,
        });
        expect(created.actor).toEqual({
          _tag: "Session",
          credentialId: expect.any(String),
          name: "Test phone",
        });
        expect(created.undo).toEqual({ _tag: "UndoAvailable" });

        yield* logGrams({
          dateKey: day,
          mealId: lunch.id,
          foodId: rice.id,
          grams: 80,
        });
        expect((yield* latestActivity).summary).toEqual({
          _tag: "MealLogged",
          dateKey: day,
          mealId: lunch.id,
          mealName: "Lunch",
          itemCount: 1,
          energyKcal: 280,
          estimatedCount: 0,
          unknownEnergyCount: 0,
          repeatedFromDateKey: null,
        });

        const bodyWeights = yield* BodyWeights;
        yield* bodyWeights.save({
          input: { dateKey: day, weightKilograms: "74.1" },
        });
        expect((yield* latestActivity).summary).toEqual({
          _tag: "WeightSaved",
          dateKey: day,
          weightKilograms: 74.1,
          previousWeightKilograms: null,
        });

        const dailyLogs = yield* DailyLogs;
        yield* dailyLogs.setWaterServings({
          input: { dateKey: day, waterServings: 3 },
        });
        expect((yield* latestActivity).summary).toEqual({
          _tag: "WaterSet",
          dateKey: day,
          servings: 3,
          previousServings: null,
        });

        const recordableEvents = yield* RecordableEvents;
        const walk = yield* recordableEvents.create({
          input: { emoji: "🚶", name: "Walk" },
        });
        expect((yield* latestActivity).summary).toMatchObject({
          _tag: "EventTypeChanged",
          change: "created",
        });
        const recordedEvents = yield* RecordedEvents;
        yield* recordedEvents.recordOnPastDay({
          input: {
            recordableEventId: walk.recordableEvent.id,
            dateKey: day,
          },
        });
        expect((yield* latestActivity).summary).toEqual({
          _tag: "EventsRecorded",
          dateKey: day,
          events: [{ name: "Walk", emoji: "🚶" }],
        });
      }).pipe(Effect.provide(remoteServicesFor(session)));

      yield* Effect.gen(function* () {
        const foods = yield* Foods;
        const list = yield* foods.list();
        const rice = list.find((food) => food.name === "Riso basmati");
        const mealEntries = yield* MealEntries;
        const entries = yield* mealEntries.listForDay({
          input: { dateKey: day },
        });
        const [lunchEntry] = entries;
        if (rice === undefined || lunchEntry === undefined) {
          return yield* Effect.die("The session's data is there.");
        }
        yield* mealEntries.copyToMeal({
          input: {
            dateKey: nextDay,
            mealId: lunchEntry.mealId,
            mealEntryIds: [lunchEntry.id],
          },
        });
        const copied = yield* latestActivity;
        expect(copied.summary).toMatchObject({
          _tag: "MealLogged",
          dateKey: nextDay,
          itemCount: 1,
          repeatedFromDateKey: day,
        });
        expect(copied.actor).toEqual({
          _tag: "Token",
          credentialId: agent.credential.id,
          name: "Claude",
          scope: "log",
        });
        yield* mealEntries.delete({ input: { mealEntryId: lunchEntry.id } });
        expect((yield* latestActivity).summary).toMatchObject({
          _tag: "MealEntryDeleted",
          dateKey: day,
          mealName: "Lunch",
          description: "Riso basmati",
          energyKcal: 280,
        });
      }).pipe(Effect.provide(remoteServicesFor(agent.token)));

      const page = yield* Effect.gen(function* () {
        const activity = yield* ActivityLog;
        const first = yield* activity.list({ input: { limit: 3 } });
        const second = yield* activity.list({
          input: { limit: 3, before: first.nextBefore },
        });
        return { first, second };
      }).pipe(Effect.provide(remoteServicesFor(session)));
      const ids = [...page.first.entries, ...page.second.entries].map(
        (entry) => entry.id
      );
      expect(ids).toEqual(ids.toSorted((left, right) => right - left));
      expect(Array.dedupe(ids)).toHaveLength(6);
    }).pipe(Effect.provide(Server))
  );

  it.effect("undoes creates, edits and deletes of every kind", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      yield* Effect.gen(function* () {
        const { breakfast, lunch } = yield* setupPlan;
        const mealEntries = yield* MealEntries;
        const foods = yield* Foods;
        const bodyWeights = yield* BodyWeights;
        const dailyLogs = yield* DailyLogs;
        const recordableEvents = yield* RecordableEvents;
        const recordedEvents = yield* RecordedEvents;
        const entriesOn = (dateKey: string) =>
          mealEntries.listForDay({ input: { dateKey } });

        const oats = yield* createFood({ name: "Oats", energyKcal: "389" });
        const createdFood = yield* latestActivity;
        yield* foods.editFoodDetails({
          input: {
            foodId: oats.id,
            name: "Rolled oats",
            energyKcal: "380",
            proteinGrams: "13",
            carbsGrams: "60",
            fatGrams: "7",
          },
        });
        yield* undo((yield* latestActivity).id);
        expect((yield* foods.get({ input: { foodId: oats.id } })).name).toBe(
          "Oats"
        );

        const entry = yield* logGrams({
          dateKey: day,
          mealId: breakfast.id,
          foodId: oats.id,
          grams: 60,
        });
        yield* mealEntries.revise({
          input: {
            mealEntryId: entry.id,
            quantity: { _tag: "MeasuredFoodQuantity", amount: "90", unit: "g" },
          },
        });
        yield* undo((yield* latestActivity).id);
        const [restored] = yield* entriesOn(day);
        expect(restored?.kind === "catalog" && restored.quantity).toMatchObject(
          { amount: 60 }
        );
        yield* mealEntries.delete({ input: { mealEntryId: entry.id } });
        expect(yield* entriesOn(day)).toHaveLength(0);
        yield* undo((yield* latestActivity).id);
        expect((yield* entriesOn(day)).map((found) => found.id)).toEqual([
          entry.id,
        ]);

        yield* logGrams({
          dateKey: day,
          mealId: breakfast.id,
          foodId: oats.id,
          grams: 30,
          estimated: true,
        });
        const sources = yield* entriesOn(day);
        yield* mealEntries.copyToMeal({
          input: {
            dateKey: nextDay,
            mealId: lunch.id,
            mealEntryIds: sources.map((source) => source.id),
          },
        });
        const copy = yield* latestActivity;
        expect(copy.summary).toMatchObject({
          _tag: "MealLogged",
          itemCount: 2,
          estimatedCount: 1,
        });
        expect(yield* entriesOn(nextDay)).toHaveLength(2);
        const undid = yield* undo(copy.id);
        expect(undid.undone.undo).toEqual({
          _tag: "Undone",
          undoneBy: undid.undoActivityId,
        });
        expect(yield* entriesOn(nextDay)).toHaveLength(0);
        const undoEntry = yield* latestActivity;
        expect(undoEntry.summary).toMatchObject({
          _tag: "Undone",
          undoneActivityId: copy.id,
          undoneOperation: "MealEntries.copyToMeal",
        });
        yield* undo(undoEntry.id);
        expect(yield* entriesOn(nextDay)).toHaveLength(2);
        const activity = yield* ActivityLog;
        expect(
          (yield* activity.get({ input: { activityId: copy.id } })).undo
        ).toEqual({ _tag: "UndoAvailable" });

        yield* bodyWeights.save({
          input: { dateKey: day, weightKilograms: "74.1" },
        });
        yield* bodyWeights.save({
          input: { dateKey: day, weightKilograms: "75" },
        });
        yield* undo((yield* latestActivity).id);
        expect(
          (yield* bodyWeights.findByDate({ input: { dateKey: day } }))
            ?.weightKilograms
        ).toBe(74.1);
        yield* bodyWeights.delete({ input: { dateKey: day } });
        yield* undo((yield* latestActivity).id);
        expect(
          (yield* bodyWeights.findByDate({ input: { dateKey: day } }))
            ?.weightKilograms
        ).toBe(74.1);
        const savedWeight = yield* bodyWeights.save({
          input: { dateKey: nextDay, weightKilograms: "73.9" },
        });
        expect(savedWeight.previousBodyWeightEntry).toBeNull();
        yield* undo((yield* latestActivity).id);
        expect(
          yield* bodyWeights.findByDate({ input: { dateKey: nextDay } })
        ).toBeNull();

        yield* dailyLogs.setWaterServings({
          input: { dateKey: day, waterServings: 2 },
        });
        yield* dailyLogs.setWaterServings({
          input: { dateKey: day, waterServings: 5 },
        });
        yield* undo((yield* latestActivity).id);
        const opened = yield* dailyLogs.open({ input: { dateKey: day } });
        expect(
          opened._tag === "OpenedDay" && opened.dailyLog.waterServings
        ).toBe(2);

        const walk = yield* recordableEvents.create({
          input: { emoji: "🚶", name: "Walk" },
        });
        const recorded = yield* recordedEvents.recordOnPastDay({
          input: { recordableEventId: walk.recordableEvent.id, dateKey: day },
        });
        yield* undo((yield* latestActivity).id);
        const range = {
          input: { startDateKey: day, endDateKey: day },
        };
        expect(yield* recordedEvents.listRange(range)).toHaveLength(0);
        yield* undo((yield* latestActivity).id);
        expect(yield* recordedEvents.listRange(range)).toHaveLength(1);
        yield* recordedEvents.delete({
          input: { recordedEventId: recorded.recordedEvent.id },
        });
        expect(yield* recordedEvents.listRange(range)).toHaveLength(0);
        yield* undo((yield* latestActivity).id);
        expect(yield* recordedEvents.listRange(range)).toHaveLength(1);

        const refused = yield* undo(createdFood.id).pipe(Effect.flip);
        expect(refused).toMatchObject({
          _tag: "UndoRefused",
          reason: "would-break-references",
        });
      }).pipe(Effect.provide(remoteServicesFor(session)));
    }).pipe(Effect.provide(Server))
  );

  it.effect("refuses an undo that would overwrite later writes", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      yield* Effect.gen(function* () {
        const { lunch } = yield* setupPlan;
        const mealEntries = yield* MealEntries;
        const rice = yield* createFood({ name: "Rice", energyKcal: "350" });
        const entry = yield* logGrams({
          dateKey: day,
          mealId: lunch.id,
          foodId: rice.id,
          grams: 80,
        });
        const created = yield* latestActivity;
        yield* mealEntries.revise({
          input: {
            mealEntryId: entry.id,
            quantity: {
              _tag: "MeasuredFoodQuantity",
              amount: "120",
              unit: "g",
            },
          },
        });
        const revised = yield* latestActivity;

        const refused = yield* undo(created.id).pipe(Effect.flip);
        expect(refused).toMatchObject({
          _tag: "UndoRefused",
          activityId: created.id,
          reason: "changed-since",
          conflicts: [
            {
              table: "meal_entries",
              key: `["${entry.id}"]`,
              changedBy: revised.id,
            },
          ],
        });

        const twice = yield* undo(revised.id).pipe(
          Effect.andThen(undo(revised.id)),
          Effect.flip
        );
        expect(twice).toMatchObject({ reason: "already-undone" });
        yield* undo(created.id);
        expect(
          yield* mealEntries.listForDay({ input: { dateKey: day } })
        ).toHaveLength(0);

        const pasta = yield* createFood({ name: "Pasta", energyKcal: "360" });
        const pastaCreated = yield* latestActivity;
        yield* logGrams({
          dateKey: day,
          mealId: lunch.id,
          foodId: pasta.id,
          grams: 100,
        });
        const broken = yield* undo(pastaCreated.id).pipe(Effect.flip);
        expect(broken).toMatchObject({ reason: "would-break-references" });
        const foods = yield* Foods;
        expect((yield* foods.get({ input: { foodId: pasta.id } })).name).toBe(
          "Pasta"
        );

        const missing = yield* undo(999).pipe(Effect.flip);
        expect(missing).toMatchObject({
          _tag: "ActivityNotFound",
          activityId: ActivityId.make(999),
        });
      }).pipe(Effect.provide(remoteServicesFor(session)));
    }).pipe(Effect.provide(Server))
  );
});
