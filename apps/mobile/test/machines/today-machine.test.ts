import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";

import { TodayMachine } from "@/machines/today-machine";
import { AppActivity } from "@/machines/services/app-activity";

const _start = ({ activations }: { readonly activations: Queue.Queue<void> }) =>
  LocalMachine.start(TodayMachine, {
    dateKey: Domain.DateKey.make("2026-11-09"),
  }).pipe(
    Effect.provide(
      Layer.succeed(AppActivity, {
        activations: Stream.fromQueue(activations),
      })
    )
  );

describe("TodayMachine", () => {
  it.effect("is a valid machine", () =>
    Effect.gen(function* () {
      const report = yield* MachineTest.check(TodayMachine, {
        input: { dateKey: Domain.DateKey.make("2026-11-09") },
      });

      expect(report.ok).toBe(true);
    })
  );

  it.effect("moves to the new day when the app becomes active", () =>
    Effect.gen(function* () {
      const activations = yield* Queue.unbounded<void>();

      yield* TestClock.setTime(new Date(2026, 10, 9, 23, 59, 40).getTime());
      const machine = yield* _start({ activations });

      yield* TestClock.setTime(new Date(2026, 10, 10, 7, 30, 0).getTime());
      yield* Queue.offer(activations, undefined);
      const { state } = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.dateKey === "2026-11-10"
      );

      expect(state.value.dateKey).toBe("2026-11-10");
    }).pipe(Effect.scoped)
  );

  it.effect("moves to the new day at midnight while open", () =>
    Effect.gen(function* () {
      const activations = yield* Queue.unbounded<void>();

      yield* TestClock.setTime(new Date(2026, 10, 9, 23, 59, 30).getTime());
      const machine = yield* _start({ activations });

      yield* TestClock.adjust("1 minute");
      const { state } = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.dateKey === "2026-11-10"
      );

      expect(state.value.dateKey).toBe("2026-11-10");
    }).pipe(Effect.scoped)
  );
});
