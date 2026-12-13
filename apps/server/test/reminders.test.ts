import { describe, expect, it } from "@effect/vitest";
import { ActivityLog } from "@mai/api/services/activity-log";
import { Reminders } from "@mai/api/services/reminders";
import { ReminderNotificationData } from "@mai/api/notifications";
import { ExpoPushToken } from "@mai/api/push";
import { PushDevices } from "@mai/api/services/push-devices";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { DateKey } from "@mai/nutrition/domain";
import { ReminderSettings } from "@mai/nutrition/reminders";
import { Effect, Option, Schema } from "effect";

import { createFood, logGrams, setupPlan } from "./data.ts";
import {
  ExpoFake,
  TestServer,
  devLogin,
  gitHubAs,
  ownerObject,
  remoteServicesFor,
  requestJson,
} from "./harness.ts";

const _serverWith = (expo: ExpoFake) =>
  TestServer.layer({
    stage: "test",
    devLogin: true,
    gitHub: gitHubAs(4242),
    expo,
  });

const _utc = (dateTime: string) => Date.parse(`${dateTime}:00Z`);

const _mealsOnly = (
  meals: Partial<(typeof ReminderSettings.Encoded)["meals"]>
) =>
  Schema.decodeUnknownEffect(ReminderSettings)({
    weight: { enabled: false },
    meals: { defaultTimes: ["10:30", "14:30", "20:00"], ...meals },
    yesterday: { enabled: false },
  }).pipe(Effect.orDie);

const _dateKey = (value: string) =>
  Schema.decodeUnknownEffect(DateKey)(value).pipe(Effect.orDie);

const _setTimeZone = ({
  session,
  timeZone,
}: {
  readonly session: string;
  readonly timeZone: string;
}) =>
  requestJson({
    path: "/owner/time-zone",
    method: "PUT",
    token: session,
    body: { timeZone },
  }).pipe(
    Effect.tap((response) =>
      Effect.sync(() => expect(response.status).toBe(200))
    )
  );

const registerPhone = Effect.gen(function* () {
  const devices = yield* PushDevices;
  yield* devices.register({
    input: {
      expoPushToken: ExpoPushToken.make("ExponentPushToken[phone-1]"),
      platform: "ios",
      deviceName: "iPhone",
    },
  });
});

const _reminderData = (expo: ExpoFake) =>
  expo.messages.flatMap((message) =>
    Option.toArray(
      Option.map(
        Schema.decodeUnknownOption(ReminderNotificationData)(message.data),
        (data) => ({ message, data })
      )
    )
  );

describe("reminders", () => {
  it.effect("sends a meal reminder once, at its local time", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const owner = yield* ownerObject;
      yield* owner.setNow(_utc("2026-12-10T08:00"));
      const session = yield* devLogin;
      const phone = remoteServicesFor(session);
      yield* _setTimeZone({ session, timeZone: "Europe/Rome" });

      const { breakfast, lunch } = yield* Effect.gen(function* () {
        const plan = yield* setupPlan;
        const rice = yield* createFood({ name: "Rice", energyKcal: "350" });
        yield* logGrams({
          dateKey: "2026-12-09",
          mealId: plan.lunch.id,
          foodId: rice.id,
          grams: 80,
        });
        yield* logGrams({
          dateKey: "2026-12-10",
          mealId: plan.breakfast.id,
          foodId: rice.id,
          grams: 40,
        });
        const reminders = yield* Reminders;
        yield* reminders.setSettings({ input: yield* _mealsOnly({}) });
        yield* registerPhone;
        return plan;
      }).pipe(Effect.provide(phone));

      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T09:30"));
      yield* owner.setNow(_utc("2026-12-10T09:30"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toEqual([]);
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T13:30"));

      yield* owner.setNow(_utc("2026-12-10T13:30"));
      yield* owner.fireAlarm;
      const [sent] = _reminderData(expo);
      expect(_reminderData(expo)).toHaveLength(1);
      expect(sent?.message).toMatchObject({
        title: "Lunch isn't logged yet.",
        body: "Add it now, or repeat a meal you had before.",
        categoryId: "mai_meal_repeat",
        channelId: "reminders",
      });
      expect(sent?.data).toEqual({
        _tag: "Reminder",
        version: 1,
        reminderId: `meal-not-logged:2026-12-10:${lunch.id}`,
        kind: "meal-not-logged",
        subjectDateKey: "2026-12-10",
        mealId: lunch.id,
        actions: [
          { _tag: "SameAsYesterday", dateKey: "2026-12-10", mealId: lunch.id },
          { _tag: "Later", snoozeMinutes: 60 },
        ],
      });
      expect(breakfast.id).not.toBe(lunch.id);

      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T13:45"));
      yield* owner.setNow(_utc("2026-12-10T13:45"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toHaveLength(1);
      expect(expo.receiptRequests).toHaveLength(1);
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T19:00"));

      const status = yield* Effect.gen(function* () {
        const reminders = yield* Reminders;
        return yield* reminders.status();
      }).pipe(Effect.provide(phone));
      expect(status).toMatchObject({
        timeZone: "Europe/Rome",
        nextCheckAt: _utc("2026-12-10T19:00"),
        deviceCount: 1,
      });
      expect(status.recent.map((row) => row.reminderId)).toEqual([
        sent?.data.reminderId,
      ]);
    }).pipe(Effect.provide(_serverWith(expo)));
  });

  it.effect("Later snoozes, and a quick action logs as the reminder", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const owner = yield* ownerObject;
      yield* owner.setNow(_utc("2026-12-10T08:00"));
      const session = yield* devLogin;
      const phone = remoteServicesFor(session);
      yield* _setTimeZone({ session, timeZone: "Europe/Rome" });
      const { lunch } = yield* Effect.gen(function* () {
        const plan = yield* setupPlan;
        const rice = yield* createFood({ name: "Rice", energyKcal: "350" });
        yield* logGrams({
          dateKey: "2026-12-09",
          mealId: plan.lunch.id,
          foodId: rice.id,
          grams: 80,
        });
        const reminders = yield* Reminders;
        yield* reminders.setSettings({
          input: yield* _mealsOnly({
            defaultTimes: [],
            overrides: [
              { mealId: plan.lunch.id, enabled: true, time: "14:30" },
            ],
          }),
        });
        yield* registerPhone;
        return plan;
      }).pipe(Effect.provide(phone));
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T13:30"));

      yield* owner.setNow(_utc("2026-12-10T13:30"));
      yield* owner.fireAlarm;
      const [first] = _reminderData(expo);
      if (first === undefined) {
        return yield* Effect.die("The lunch reminder was sent.");
      }
      expect(first.message.categoryId).toBe("mai_meal_repeat_fasting");

      const snoozed = yield* Effect.gen(function* () {
        const reminders = yield* Reminders;
        return yield* reminders.snooze({
          input: { reminderId: first.data.reminderId },
        });
      }).pipe(Effect.provide(phone));
      expect(snoozed.until).toBe(_utc("2026-12-10T14:30"));
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T13:45"));
      yield* owner.setNow(_utc("2026-12-10T13:45"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toHaveLength(1);
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T14:30"));
      yield* owner.setNow(_utc("2026-12-10T14:30"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toHaveLength(2);

      yield* owner.setNow(_utc("2026-12-10T14:36"));
      const ran = yield* Effect.gen(function* () {
        const reminders = yield* Reminders;
        return yield* reminders.runAction({
          input: {
            reminderId: first.data.reminderId,
            action: {
              _tag: "SameAsYesterday",
              dateKey: yield* _dateKey("2026-12-10"),
              mealId: lunch.id,
            },
          },
        });
      }).pipe(Effect.provide(phone));
      const entry = yield* Effect.gen(function* () {
        const activity = yield* ActivityLog;
        if (ran.activityId === null) {
          return yield* Effect.die("The action wrote.");
        }
        return yield* activity.get({ input: { activityId: ran.activityId } });
      }).pipe(Effect.provide(phone));
      expect(entry.actor).toMatchObject({
        _tag: "ReminderAction",
        name: "Test phone",
        reminderKind: "meal-not-logged",
        action: "SameAsYesterday",
      });
      expect(entry.summary).toMatchObject({
        _tag: "MealLogged",
        mealName: "Lunch",
        itemCount: 1,
        energyKcal: 280,
        repeatedFromDateKey: "2026-12-09",
      });
      expect(expo.messages).toHaveLength(2);
      const logged = yield* Effect.gen(function* () {
        const mealEntries = yield* MealEntries;
        return yield* mealEntries.listForDay({
          input: { dateKey: "2026-12-10" },
        });
      }).pipe(Effect.provide(phone));
      expect(logged.map((row) => row.mealId)).toEqual([lunch.id]);

      const refused = yield* Effect.gen(function* () {
        const reminders = yield* Reminders;
        return yield* reminders.runAction({
          input: {
            reminderId: first.data.reminderId,
            action: {
              _tag: "SameAsYesterday",
              dateKey: yield* _dateKey("2026-12-12"),
              mealId: lunch.id,
            },
          },
        });
      }).pipe(Effect.provide(phone), Effect.flip);
      expect(refused).toMatchObject({
        _tag: "ReminderActionRefused",
        reason: "nothing-to-repeat",
      });
    }).pipe(Effect.provide(_serverWith(expo)));
  });

  it.effect("follows a change of time zone without sending twice", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const owner = yield* ownerObject;
      yield* owner.setNow(_utc("2026-12-10T10:00"));
      const session = yield* devLogin;
      const phone = remoteServicesFor(session);
      yield* _setTimeZone({ session, timeZone: "Europe/Rome" });
      const { breakfast } = yield* Effect.gen(function* () {
        const plan = yield* setupPlan;
        const reminders = yield* Reminders;
        yield* reminders.setSettings({
          input: yield* _mealsOnly({ defaultTimes: ["12:00"] }),
        });
        yield* registerPhone;
        return plan;
      }).pipe(Effect.provide(phone));
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T11:00"));

      yield* owner.setNow(_utc("2026-12-10T11:00"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo).map((sent) => sent.data.reminderId)).toEqual([
        `meal-not-logged:2026-12-10:${breakfast.id}`,
      ]);

      yield* owner.setNow(_utc("2026-12-10T11:15"));
      yield* owner.fireAlarm;

      yield* owner.setNow(_utc("2026-12-10T11:20"));
      yield* _setTimeZone({ session, timeZone: "America/New_York" });
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T17:00"));
      yield* owner.setNow(_utc("2026-12-10T17:00"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toHaveLength(1);

      yield* owner.setNow(_utc("2026-12-11T04:05"));
      yield* _setTimeZone({ session, timeZone: "Asia/Tokyo" });
      expect(_reminderData(expo).map((sent) => sent.data.reminderId)).toEqual([
        `meal-not-logged:2026-12-10:${breakfast.id}`,
        `meal-not-logged:2026-12-11:${breakfast.id}`,
      ]);
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-11T04:20"));
      yield* owner.setNow(_utc("2026-12-11T04:20"));
      yield* owner.fireAlarm;
      expect(_reminderData(expo)).toHaveLength(2);
      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-12T03:00"));
    }).pipe(Effect.provide(_serverWith(expo)));
  });

  it.effect("reminds of the weight and of an empty yesterday", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const owner = yield* ownerObject;
      yield* owner.setNow(_utc("2026-12-10T05:00"));
      const session = yield* devLogin;
      const phone = remoteServicesFor(session);
      yield* _setTimeZone({ session, timeZone: "Europe/Rome" });
      yield* Effect.gen(function* () {
        yield* setupPlan;
        const bodyWeights = yield* BodyWeights;
        yield* bodyWeights.save({
          input: { dateKey: "2026-12-09", weightKilograms: "74.3" },
        });
        const reminders = yield* Reminders;
        yield* reminders.setSettings({
          input: yield* Schema.decodeUnknownEffect(ReminderSettings)({
            meals: { enabled: false },
          }).pipe(Effect.orDie),
        });
        yield* registerPhone;
      }).pipe(Effect.provide(phone));

      expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T06:00"));
      yield* owner.setNow(_utc("2026-12-10T06:00"));
      yield* owner.fireAlarm;
      const [weight] = _reminderData(expo);
      expect(weight?.message).toMatchObject({
        title: "Weight?",
        body: "Yesterday 74.3 kg",
        categoryId: "mai_weight",
      });
      expect(weight?.data.actions).toEqual([
        { _tag: "EnterWeight", dateKey: "2026-12-10" },
        { _tag: "Later", snoozeMinutes: 60 },
      ]);

      yield* owner.setNow(_utc("2026-12-10T08:00"));
      yield* owner.fireAlarm;
      const [, yesterday] = _reminderData(expo);
      if (yesterday === undefined) {
        return yield* Effect.die("The yesterday reminder was sent.");
      }
      expect(yesterday.message).toMatchObject({
        title: "Nothing recorded yesterday.",
        categoryId: "mai_yesterday",
      });
      expect(yesterday.data).toMatchObject({
        kind: "yesterday-nothing-recorded",
        subjectDateKey: "2026-12-09",
        mealId: null,
      });

      const ran = yield* Effect.gen(function* () {
        const reminders = yield* Reminders;
        return yield* reminders.runAction({
          input: {
            reminderId: yesterday.data.reminderId,
            action: {
              _tag: "MarkAsFasting",
              dateKey: yield* _dateKey("2026-12-09"),
            },
          },
        });
      }).pipe(Effect.provide(phone));
      const entry = yield* Effect.gen(function* () {
        const activity = yield* ActivityLog;
        const page = yield* activity.list({ input: { limit: 1 } });
        return page.entries[0];
      }).pipe(Effect.provide(phone));
      expect(entry?.id).toBe(ran.activityId);
      expect(entry?.actor).toMatchObject({
        _tag: "ReminderAction",
        reminderKind: "yesterday-nothing-recorded",
        action: "MarkAsFasting",
      });
      expect(entry?.summary).toMatchObject({
        _tag: "DayModeSet",
        dateKey: "2026-12-09",
        mode: "fasting",
      });
    }).pipe(Effect.provide(_serverWith(expo)));
  });

  it.effect(
    "stays quiet without a time zone or a device, then catches up",
    () => {
      const expo = new ExpoFake();
      return Effect.gen(function* () {
        const owner = yield* ownerObject;
        yield* owner.setNow(_utc("2026-12-10T13:30"));
        const session = yield* devLogin;
        const phone = remoteServicesFor(session);
        yield* Effect.gen(function* () {
          yield* setupPlan;
          const reminders = yield* Reminders;
          yield* reminders.setSettings({ input: yield* _mealsOnly({}) });
        }).pipe(Effect.provide(phone));
        expect(yield* owner.scheduledAlarm).toBeNull();
        yield* _setTimeZone({ session, timeZone: "Europe/Rome" });
        yield* owner.fireAlarm;
        expect(expo.messages).toHaveLength(0);
        expect(yield* owner.scheduledAlarm).toBe(_utc("2026-12-10T19:00"));

        yield* registerPhone.pipe(Effect.provide(phone));
        expect(expo.messages.map((message) => message.title)).toEqual([
          "Breakfast isn't logged yet.",
          "Lunch isn't logged yet.",
        ]);
      }).pipe(Effect.provide(_serverWith(expo)));
    }
  );
});
