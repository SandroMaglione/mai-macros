import { describe, expect, it } from "@effect/vitest";
import type { ReadOutcome } from "@mai/api/client/read-cache";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, PubSub, Stream, SubscriptionRef } from "effect";
import { TestClock } from "effect/testing";

import {
  ConnectionHintMachine,
  ConnectionHintStates,
} from "@/machines/connection-hint-machine";
import type { ConnectionStatus } from "@/machines/services/account";
import { Connectivity } from "@/machines/services/connectivity";
import { reconnections } from "@/machines/services/data-changes";

const _settle = Effect.gen(function* () {
  for (let step = 0; step < 10; step++) {
    yield* Effect.yieldNow;
  }
});

const _start = Effect.fnUntraced(function* (initial: ConnectionStatus) {
  const connection = yield* SubscriptionRef.make<ConnectionStatus>(initial);
  const reads = yield* PubSub.unbounded<ReadOutcome>();
  const machine = yield* LocalMachine.start(ConnectionHintMachine).pipe(
    Effect.provide(
      Layer.succeed(Connectivity, {
        connection: SubscriptionRef.changes(connection),
        reads: Stream.fromPubSub(reads),
      })
    )
  );
  yield* _settle;

  const shown = Effect.map(machine.state, (state) =>
    ConnectionHintStates.matches(state, "Outdated")
  );
  const connect = (status: ConnectionStatus) =>
    SubscriptionRef.set(connection, status).pipe(Effect.andThen(_settle));
  const read = (outcome: ReadOutcome) =>
    PubSub.publish(reads, outcome).pipe(Effect.andThen(_settle));

  return { connect, machine, read, shown };
});

describe("ConnectionHintMachine", () => {
  it.effect("is a valid machine", () =>
    Effect.gen(function* () {
      const report = yield* MachineTest.check(ConnectionHintMachine);

      expect(report.ok).toBe(true);
    })
  );

  it.effect(
    "shows the hint when the connection stays down and clears it once the data refreshed",
    () =>
      Effect.gen(function* () {
        const hint = yield* _start("Live");
        expect(yield* hint.shown).toBe(false);

        yield* hint.connect("Offline");
        yield* hint.connect("Connecting");
        yield* TestClock.adjust("2999 millis");
        yield* _settle;
        expect(yield* hint.shown).toBe(false);

        yield* TestClock.adjust("1 millis");
        yield* _settle;
        expect(yield* hint.shown).toBe(true);

        yield* hint.read("Answered");
        expect(yield* hint.shown).toBe(true);

        yield* hint.connect("Live");
        expect(yield* hint.shown).toBe(true);

        yield* hint.read("Unanswered");
        expect(yield* hint.shown).toBe(true);

        yield* hint.read("Answered");
        expect(yield* hint.shown).toBe(false);
      }).pipe(Effect.scoped)
  );

  it.effect(
    "stays quiet through a short reconnect or a return from the background",
    () =>
      Effect.gen(function* () {
        const hint = yield* _start("Connecting");

        yield* hint.connect("Live");
        yield* hint.connect("Offline");
        yield* TestClock.adjust("500 millis");
        yield* hint.connect("Connecting");
        yield* hint.connect("Live");
        yield* hint.connect("Paused");
        yield* TestClock.adjust("1 minute");
        yield* hint.connect("Connecting");
        yield* TestClock.adjust("200 millis");
        yield* hint.connect("Live");
        yield* TestClock.adjust("1 minute");
        yield* _settle;

        expect(yield* hint.shown).toBe(false);
      }).pipe(Effect.scoped)
  );

  it.effect("shows the hint at once when a refresh fails while live", () =>
    Effect.gen(function* () {
      const hint = yield* _start("Live");

      yield* hint.read("Answered");
      expect(yield* hint.shown).toBe(false);

      yield* hint.read("Unanswered");
      expect(yield* hint.shown).toBe(true);

      yield* hint.read("Answered");
      const { state } = yield* Machine.waitFor(hint.machine, ({ state }) =>
        ConnectionHintStates.matches(state, "Current")
      );
      expect(state.value.connection).toBe("Live");
    }).pipe(Effect.scoped)
  );

  it.effect("shows the hint during the grace period when a refresh fails", () =>
    Effect.gen(function* () {
      const hint = yield* _start("Live");

      yield* hint.connect("Offline");
      yield* hint.read("Unanswered");

      expect(yield* hint.shown).toBe(true);
    }).pipe(Effect.scoped)
  );
});

describe("reconnections", () => {
  it.effect("reports each return to live after the current status", () =>
    Effect.gen(function* () {
      const reported = yield* Stream.fromIterable<ConnectionStatus>([
        "Live",
        "Live",
        "Offline",
        "Connecting",
        "Live",
        "Paused",
        "Connecting",
        "Live",
      ]).pipe(reconnections, Stream.runCollect);

      expect(reported).toHaveLength(2);
    })
  );

  it.effect("reports the first live status after starting offline", () =>
    Effect.gen(function* () {
      const reported = yield* Stream.fromIterable<ConnectionStatus>([
        "Offline",
        "Connecting",
        "Live",
      ]).pipe(reconnections, Stream.runCollect);

      expect(reported).toHaveLength(1);
    })
  );
});
