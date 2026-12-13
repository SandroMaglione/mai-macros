import { describe, expect, it } from "@effect/vitest";
import { decodeNotificationData } from "@mai/api/notifications";
import { ExpoPushToken } from "@mai/api/push";
import { PushDevices } from "@mai/api/services/push-devices";
import { Effect, Option } from "effect";

import { createFood, latestActivity, logGrams, setupPlan } from "./data.ts";
import {
  ExpoFake,
  TestServer,
  devLogin,
  gitHubAs,
  issueToken,
  ownerObject,
  remoteServicesFor,
  requestJson,
} from "./harness.ts";

const _serverWith = ({
  expo,
  expoAccessToken,
}: {
  readonly expo: ExpoFake;
  readonly expoAccessToken: string | undefined;
}) =>
  TestServer.layer({
    stage: "test",
    devLogin: true,
    gitHub: gitHubAs(4242),
    expo,
    ...(expoAccessToken === undefined ? {} : { expoAccessToken }),
  });

const phoneToken = ExpoPushToken.make("ExponentPushToken[phone-1]");
const tabletToken = ExpoPushToken.make("ExponentPushToken[tablet-1]");

const _register = ({
  expoPushToken,
  deviceName,
}: {
  readonly expoPushToken: ExpoPushToken;
  readonly deviceName: string;
}) =>
  Effect.gen(function* () {
    const devices = yield* PushDevices;
    return yield* devices.register({
      input: { expoPushToken, platform: "ios", deviceName },
    });
  });

const listDevices = Effect.gen(function* () {
  const devices = yield* PushDevices;
  return (yield* devices.list()).map((device) => device.expoPushToken);
});

const start = Date.UTC(2026, 11, 10, 9, 0);
const _minutes = (count: number) => count * 60 * 1000;

describe("push", () => {
  it.effect("confirms a token's write and not the phone's own", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const session = yield* devLogin;
      const claude = yield* issueToken({
        session,
        name: "Claude",
        scope: "agent",
      });
      const { lunch } = yield* Effect.gen(function* () {
        const device = yield* _register({
          expoPushToken: phoneToken,
          deviceName: "iPhone",
        });
        expect(device.credentialId).toBeDefined();
        const plan = yield* setupPlan;
        yield* createFood({ name: "Rice", energyKcal: "350" });
        return plan;
      }).pipe(Effect.provide(remoteServicesFor(session)));
      expect(expo.messages).toHaveLength(0);

      const entry = yield* Effect.gen(function* () {
        const food = yield* createFood({
          name: "Yogurt greco 0%",
          energyKcal: "57",
        });
        yield* logGrams({
          dateKey: "2026-12-10",
          mealId: lunch.id,
          foodId: food.id,
          grams: 150,
          estimated: true,
        });
        return yield* latestActivity;
      }).pipe(Effect.provide(remoteServicesFor(claude.token)));

      expect(expo.messages.map((message) => message.title)).toEqual([
        "New food by Claude",
        "Lunch logged by Claude",
      ]);
      const [, logged] = expo.messages;
      expect(logged).toMatchObject({
        to: phoneToken,
        body: "1 item · 86 kcal · 1 estimated",
        categoryId: "mai_write",
        channelId: "activity",
      });
      const data = decodeNotificationData(logged?.data);
      expect(Option.getOrThrow(data)).toMatchObject({
        _tag: "WriteConfirmation",
        version: 1,
        activityId: entry.id,
        operation: "MealEntries.create",
        actor: { _tag: "Token", name: "Claude" },
      });
      expect(expo.authorizations.every((value) => value === null)).toBe(true);
    }).pipe(Effect.provide(_serverWith({ expo, expoAccessToken: undefined })));
  });

  it.effect("sends the access token when one is configured", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const session = yield* devLogin;
      const claude = yield* issueToken({
        session,
        name: "Claude",
        scope: "log",
      });
      yield* _register({
        expoPushToken: phoneToken,
        deviceName: "iPhone",
      }).pipe(Effect.provide(remoteServicesFor(session)));
      yield* createFood({ name: "Rice", energyKcal: "100" }).pipe(
        Effect.provide(remoteServicesFor(claude.token))
      );
      expect(expo.messages).toHaveLength(1);
      expect(expo.authorizations).toEqual(["Bearer expo-secret"]);
    }).pipe(
      Effect.provide(_serverWith({ expo, expoAccessToken: "expo-secret" }))
    );
  });

  it.effect("only a session registers, and sign-out drops its devices", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const phone = yield* devLogin;
      const tablet = yield* devLogin;
      const claude = yield* issueToken({
        session: phone,
        name: "Claude",
        scope: "admin",
      });
      const refused = yield* _register({
        expoPushToken: phoneToken,
        deviceName: "Claude",
      }).pipe(Effect.provide(remoteServicesFor(claude.token)), Effect.flip);
      expect(refused).toMatchObject({ _tag: "Forbidden" });

      yield* _register({
        expoPushToken: phoneToken,
        deviceName: "iPhone",
      }).pipe(Effect.provide(remoteServicesFor(phone)));
      yield* _register({ expoPushToken: tabletToken, deviceName: "iPad" }).pipe(
        Effect.provide(remoteServicesFor(tablet))
      );
      expect(
        yield* listDevices.pipe(Effect.provide(remoteServicesFor(phone)))
      ).toEqual([phoneToken, tabletToken]);

      const logout = yield* requestJson({
        path: "/auth/logout",
        method: "POST",
        token: tablet,
        body: null,
      });
      expect(logout.status).toBe(204);
      expect(
        yield* listDevices.pipe(Effect.provide(remoteServicesFor(phone)))
      ).toEqual([phoneToken]);

      yield* Effect.gen(function* () {
        const devices = yield* PushDevices;
        yield* devices.unregister({ input: { expoPushToken: phoneToken } });
        expect(yield* listDevices).toEqual([]);
      }).pipe(Effect.provide(remoteServicesFor(phone)));
    }).pipe(Effect.provide(_serverWith({ expo, expoAccessToken: undefined })));
  });

  it.effect("removes a device Expo reports as not registered", () => {
    const expo = new ExpoFake();
    return Effect.gen(function* () {
      const owner = yield* ownerObject;
      yield* owner.setNow(start);
      const session = yield* devLogin;
      const claude = yield* issueToken({
        session,
        name: "Claude",
        scope: "log",
      });
      yield* Effect.gen(function* () {
        yield* _register({ expoPushToken: phoneToken, deviceName: "iPhone" });
        yield* _register({ expoPushToken: tabletToken, deviceName: "iPad" });
      }).pipe(Effect.provide(remoteServicesFor(session)));

      expo.unregistered.push(tabletToken);
      expo.failAt = "ticket";
      yield* createFood({ name: "Rice", energyKcal: "100" }).pipe(
        Effect.provide(remoteServicesFor(claude.token))
      );
      expect(
        yield* listDevices.pipe(Effect.provide(remoteServicesFor(session)))
      ).toEqual([phoneToken]);
      expect(yield* owner.scheduledAlarm).toBe(start + _minutes(15));

      expo.unregistered.push(phoneToken);
      expo.failAt = "receipt";
      yield* owner.setNow(start + _minutes(15));
      yield* owner.fireAlarm;
      expect(expo.receiptRequests).toEqual([["ticket-1"]]);
      expect(
        yield* listDevices.pipe(Effect.provide(remoteServicesFor(session)))
      ).toEqual([]);
      expect(yield* owner.scheduledAlarm).toBeNull();
    }).pipe(Effect.provide(_serverWith({ expo, expoAccessToken: undefined })));
  });
});
