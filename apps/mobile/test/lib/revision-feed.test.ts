import { describe, expect, it } from "@effect/vitest";
import { Revision } from "@mai/api/http/api";
import {
  Duration,
  Effect,
  Fiber,
  Option,
  Random,
  Redacted,
  Stream,
  SubscriptionRef,
} from "effect";
import { TestClock } from "effect/testing";

import {
  ReconnectSchedule,
  RevisionSocketFailure,
  reconnectDelay,
  runRevisionFeed,
} from "@/lib/revision-feed";
import type { ServerCredentials } from "@/lib/server-connection";
import type { ConnectionStatus } from "@/machines/services/account";

const _credentials: ServerCredentials = {
  serverUrl: "https://mai.example.com",
  token: Redacted.make("mai_session0001_secret"),
};

interface FeedLog {
  readonly statuses: ConnectionStatus[];
  readonly revisions: number[];
  readonly connects: number[];
  unauthorized: number;
}

const _start = Effect.fnUntraced(function* (options: {
  readonly log: FeedLog;
  readonly sessions: Stream.Stream<Revision, RevisionSocketFailure>[];
  readonly signedIn: boolean;
  readonly jitter?: number;
}) {
  const credentials = yield* SubscriptionRef.make(
    options.signedIn ? Option.some(_credentials) : Option.none()
  );
  const foreground = yield* SubscriptionRef.make(true);
  const fiber = yield* runRevisionFeed({
    transport: {
      connect: () =>
        Stream.unwrap(
          Effect.sync(() => {
            options.log.connects.push(options.log.connects.length + 1);
            return options.sessions.shift() ?? Stream.never;
          })
        ),
    },
    credentials: SubscriptionRef.changes(credentials),
    foreground: SubscriptionRef.changes(foreground),
    onRevision: (revision) =>
      Effect.sync(() => {
        options.log.revisions.push(revision);
      }),
    onStatus: (status) =>
      Effect.sync(() => {
        options.log.statuses.push(status);
      }),
    onUnauthorized: Effect.sync(() => {
      options.log.unauthorized += 1;
    }),
    ...ReconnectSchedule,
  }).pipe(
    Effect.provideService(Random.Random, {
      nextDoubleUnsafe: () => options.jitter ?? 0,
      nextIntUnsafe: () => 0,
    }),
    Effect.forkChild
  );
  yield* Effect.yieldNow;
  return { credentials, foreground, fiber };
});

const _log = (): FeedLog => ({
  statuses: [],
  revisions: [],
  connects: [],
  unauthorized: 0,
});

const _revisions = (...values: number[]) =>
  Stream.fromIterable(values.map((value) => Revision.make(value)));

const _settle = Effect.gen(function* () {
  for (let step = 0; step < 10; step++) {
    yield* Effect.yieldNow;
  }
});

const _delays = (jitter: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((attempt) =>
    Duration.toMillis(reconnectDelay({ attempt, jitter, ...ReconnectSchedule }))
  );

const _expectConnectsAfter = Effect.fnUntraced(function* (input: {
  readonly log: FeedLog;
  readonly delayMillis: number;
}) {
  const before = input.log.connects.length;
  yield* TestClock.adjust(Duration.millis(input.delayMillis - 1));
  yield* _settle;
  expect(input.log.connects).toHaveLength(before);
  yield* TestClock.adjust(Duration.millis(1));
  yield* _settle;
  expect(input.log.connects).toHaveLength(before + 1);
});

describe("reconnectDelay", () => {
  it("retries within a second, doubles, and stops at five seconds", () => {
    expect(_delays(0)).toEqual([500, 1000, 2000, 4000, 5000, 5000, 5000]);
  });

  it("spreads each delay down to half of it with jitter", () => {
    expect(_delays(1)).toEqual([250, 500, 1000, 2000, 2500, 2500, 2500]);
    expect(_delays(0.5)).toEqual([375, 750, 1500, 3000, 3750, 3750, 3750]);
  });
});

describe("runRevisionFeed", () => {
  it.effect("goes live on the first revision and forwards every revision", () =>
    Effect.gen(function* () {
      const log = _log();
      const feed = yield* _start({
        log,
        sessions: [Stream.concat(_revisions(4, 5), Stream.never)],
        signedIn: true,
      });
      yield* _settle;

      expect(log.statuses).toEqual(["Connecting", "Live"]);
      expect(log.revisions).toEqual([4, 5]);
      yield* Fiber.interrupt(feed.fiber);
    })
  );

  it.effect(
    "retries quickly while the server is down, backs off to the cap, and restarts after a good connection",
    () =>
      Effect.gen(function* () {
        const log = _log();
        const feed = yield* _start({
          log,
          sessions: [
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.empty,
            _revisions(9),
            Stream.empty,
          ],
          signedIn: true,
        });
        yield* _settle;
        expect(log.connects).toEqual([1]);

        for (const delayMillis of [500, 1000, 2000, 4000, 5000, 5000]) {
          yield* _expectConnectsAfter({ log, delayMillis });
        }
        expect(log.revisions).toEqual([9]);

        yield* _expectConnectsAfter({ log, delayMillis: 500 });
        expect(
          log.statuses.filter((status) => status === "Offline")
        ).toHaveLength(8);

        yield* Fiber.interrupt(feed.fiber);
      })
  );

  it.effect("waits at most half as long with the largest jitter", () =>
    Effect.gen(function* () {
      const log = _log();
      const feed = yield* _start({
        log,
        sessions: [Stream.empty, Stream.empty, Stream.empty],
        signedIn: true,
        jitter: 1,
      });
      yield* _settle;
      for (const delayMillis of [250, 500]) {
        yield* _expectConnectsAfter({ log, delayMillis });
      }

      yield* Fiber.interrupt(feed.fiber);
    })
  );

  it.effect(
    "connects at once when the app returns to the foreground during an outage",
    () =>
      Effect.gen(function* () {
        const log = _log();
        const feed = yield* _start({
          log,
          sessions: [
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.empty,
            Stream.concat(_revisions(12), Stream.never),
          ],
          signedIn: true,
        });
        yield* _settle;
        for (const delayMillis of [500, 1000, 2000, 4000]) {
          yield* _expectConnectsAfter({ log, delayMillis });
        }
        expect(log.connects).toHaveLength(5);
        expect(log.statuses.at(-1)).toBe("Offline");

        yield* SubscriptionRef.set(feed.foreground, false);
        yield* _settle;
        expect(log.statuses.at(-1)).toBe("Paused");
        yield* TestClock.adjust("1 minute");
        yield* _settle;
        expect(log.connects).toHaveLength(5);

        yield* SubscriptionRef.set(feed.foreground, true);
        yield* _settle;
        expect(log.connects).toHaveLength(6);
        expect(log.revisions).toEqual([12]);
        expect(log.statuses.at(-1)).toBe("Live");

        yield* Fiber.interrupt(feed.fiber);
      })
  );

  it.effect("stops and signs out when the server rejects the credential", () =>
    Effect.gen(function* () {
      const log = _log();
      const feed = yield* _start({
        log,
        sessions: [
          Stream.fail(
            new RevisionSocketFailure({
              reason: "Unauthorized",
              message: "401 The credential was revoked.",
            })
          ),
        ],
        signedIn: true,
      });
      yield* _settle;
      yield* TestClock.adjust("1 minute");
      yield* _settle;

      expect(log.unauthorized).toBe(1);
      expect(log.connects).toEqual([1]);
      expect(log.statuses).toEqual(["Connecting", "Offline"]);
      yield* Fiber.interrupt(feed.fiber);
    })
  );

  it.effect("pauses in the background and reconnects in the foreground", () =>
    Effect.gen(function* () {
      const log = _log();
      const feed = yield* _start({
        log,
        sessions: [
          Stream.concat(_revisions(1), Stream.never),
          Stream.concat(_revisions(2), Stream.never),
        ],
        signedIn: true,
      });
      yield* _settle;
      expect(log.statuses).toEqual(["Connecting", "Live"]);

      yield* SubscriptionRef.set(feed.foreground, false);
      yield* _settle;
      expect(log.statuses.at(-1)).toBe("Paused");

      yield* SubscriptionRef.set(feed.foreground, true);
      yield* _settle;
      expect(log.connects).toEqual([1, 2]);
      expect(log.revisions).toEqual([1, 2]);
      expect(log.statuses.at(-1)).toBe("Live");
      yield* Fiber.interrupt(feed.fiber);
    })
  );

  it.effect("stays offline without a session and connects after sign-in", () =>
    Effect.gen(function* () {
      const log = _log();
      const feed = yield* _start({
        log,
        sessions: [Stream.concat(_revisions(3), Stream.never)],
        signedIn: false,
      });
      yield* _settle;
      expect(log.statuses).toEqual(["Offline"]);
      expect(log.connects).toEqual([]);

      yield* SubscriptionRef.set(feed.credentials, Option.some(_credentials));
      yield* _settle;
      expect(log.connects).toEqual([1]);
      expect(log.revisions).toEqual([3]);
      yield* Fiber.interrupt(feed.fiber);
    })
  );
});
