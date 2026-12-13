import { describe, expect, it } from "@effect/vitest";
import { Revision } from "@mai/api/http/api";
import {
  Duration,
  Effect,
  Fiber,
  Option,
  Redacted,
  Stream,
  SubscriptionRef,
} from "effect";
import { TestClock } from "effect/testing";

import {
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
    initialDelay: Duration.seconds(1),
    maxDelay: Duration.seconds(8),
  }).pipe(Effect.forkChild);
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

describe("reconnectDelay", () => {
  it("doubles from the initial delay and stops at the maximum", () => {
    const delays = [1, 2, 3, 4, 5, 6].map((attempt) =>
      Duration.toSeconds(
        reconnectDelay({
          attempt,
          initialDelay: Duration.seconds(1),
          maxDelay: Duration.seconds(8),
        })
      )
    );

    expect(delays).toEqual([1, 2, 4, 8, 8, 8]);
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
    "reconnects with growing delays after drops and resets after a good connection",
    () =>
      Effect.gen(function* () {
        const log = _log();
        const feed = yield* _start({
          log,
          sessions: [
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

        yield* TestClock.adjust("999 millis");
        yield* _settle;
        expect(log.connects).toEqual([1]);

        yield* TestClock.adjust("1 millis");
        yield* _settle;
        expect(log.connects).toEqual([1, 2]);

        yield* TestClock.adjust("2 seconds");
        yield* _settle;
        expect(log.connects).toEqual([1, 2, 3]);

        yield* TestClock.adjust("4 seconds");
        yield* _settle;
        expect(log.connects).toEqual([1, 2, 3, 4]);
        expect(log.revisions).toEqual([9]);

        yield* TestClock.adjust("1 second");
        yield* _settle;
        expect(log.connects).toEqual([1, 2, 3, 4, 5]);
        expect(
          log.statuses.filter((status) => status === "Offline")
        ).toHaveLength(5);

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
