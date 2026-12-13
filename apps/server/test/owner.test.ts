import { describe, expect, it } from "@effect/vitest";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { OwnerProfile } from "@mai/api/http/api";
import { DateTime, Effect } from "effect";

import {
  TestServer,
  devLogin,
  gitHubAs,
  remoteServicesFor,
  requestJson,
  responseBody,
} from "./harness.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
  gitHub: gitHubAs(4242),
});

describe("owner time zone", () => {
  it.live("stores the reported zone and uses it for event dates", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const before = yield* requestJson({
        path: "/owner/me",
        method: "GET",
        token: session,
        body: null,
      }).pipe(Effect.flatMap(responseBody(OwnerProfile)));
      expect(before.timeZone).toBeNull();
      expect(before.caller.kind).toBe("session");

      const invalid = yield* requestJson({
        path: "/owner/time-zone",
        method: "PUT",
        token: session,
        body: { timeZone: "Mars/Olympus" },
      });
      expect(invalid.status).toBe(400);

      yield* Effect.forEach(
        ["Pacific/Auckland", "Pacific/Honolulu", "Asia/Tokyo"],
        (zone) =>
          Effect.gen(function* () {
            const updated = yield* requestJson({
              path: "/owner/time-zone",
              method: "PUT",
              token: session,
              body: { timeZone: zone },
            }).pipe(Effect.flatMap(responseBody(OwnerProfile)));
            expect(updated.timeZone).toBe(zone);
            const recorded = yield* Effect.gen(function* () {
              const recordableEvents = yield* RecordableEvents;
              const recordedEvents = yield* RecordedEvents;
              const existing = yield* recordableEvents.list();
              const event =
                existing[0] ??
                (yield* recordableEvents.create({
                  input: { emoji: "💧", name: "Water" },
                })).recordableEvent;
              const result = yield* recordedEvents.recordNow({
                input: { recordableEventId: event.id },
              });
              return result.recordedEvent.dateKey;
            }).pipe(Effect.provide(remoteServicesFor(session)));
            const now = yield* DateTime.now;
            expect(recorded).toBe(
              DateTime.formatIsoDate(
                DateTime.setZone(now, DateTime.zoneMakeNamedUnsafe(zone))
              )
            );
          })
      );
    }).pipe(Effect.provide(Server))
  );
});
