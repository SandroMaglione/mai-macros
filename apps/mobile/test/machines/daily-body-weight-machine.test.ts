import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import * as Store from "@mai/nutrition/services/store";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Queue, Schema, Stream } from "effect";

import {
  DailyBodyWeightEvents,
  DailyBodyWeightMachine,
  DailyBodyWeightStates,
} from "@/machines/daily-body-weight-machine";
import { DataChanges } from "@/machines/services/data-changes";

import {
  offlineMessage,
  offlineStoreError,
  serverErrorMessage,
  serverStoreError,
} from "./remote-failures.ts";

const _dateKey = Domain.DateKey.make("2026-11-08");

const _quietChanges = Layer.succeed(DataChanges, { changes: Stream.never });

const _entry = ({
  dateKey = _dateKey,
  weightKilograms,
}: {
  readonly dateKey?: Domain.DateKey;
  readonly weightKilograms: number;
}) =>
  Schema.decodeEffect(Domain.BodyWeightEntry)({
    createdAt: 100,
    dateKey,
    updatedAt: 100,
    weightKilograms,
  });

const _storeError = new Store.NutritionStoreError({ cause: "unavailable" });

const _schemaError = Effect.flatMap(
  Schema.decodeEffect(Domain.DateKey)("not a date"),
  () => Effect.die("unreachable")
);

describe("DailyBodyWeightMachine", () => {
  it.effect("ignores edits until the weight has loaded", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(DailyBodyWeightMachine, {
        input: { dateKey: _dateKey },
        events: [
          DailyBodyWeightEvents.ChangeWeight({ value: "80" }),
          DailyBodyWeightEvents.Save(),
          DailyBodyWeightEvents.DeleteWeight(),
          DailyBodyWeightEvents.Retry(),
        ],
      });

      yield* MachineTest.verify(DailyBodyWeightMachine, trace);
      expect(trace.finalConfiguration).toContain("Loading");
      expect(trace.final.value).toMatchObject({
        dateKey: _dateKey,
        entry: null,
        message: null,
        weightInput: "",
      });

      const coverage = MachineTest.coverage(DailyBodyWeightMachine, trace);
      expect(coverage.transitions.definitions.hit).toBe(0);
      expect(coverage.transitions.definitions.missing).toBe(
        coverage.transitions.definitions.total
      );
    })
  );

  it.live(
    "loads the logged weight, edits, saves and deletes it, and offers the last earlier weight",
    () =>
      Effect.gen(function* () {
        const existing = yield* _entry({ weightKilograms: 80.5 });
        const updated = yield* _entry({ weightKilograms: 79.25 });
        const older = yield* _entry({
          dateKey: Domain.DateKey.make("2026-11-01"),
          weightKilograms: 82,
        });
        const latest = yield* _entry({
          dateKey: Domain.DateKey.make("2026-11-06"),
          weightKilograms: 81,
        });
        const ranges: BodyWeights.BodyWeightRangeInput[] = [];
        const saved: BodyWeights.SaveBodyWeightInput[] = [];
        const deleted: BodyWeights.BodyWeightDateKeyInput[] = [];
        const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
          dateKey: _dateKey,
        }).pipe(
          Effect.provide(_quietChanges),
          Effect.provide(
            Layer.mock(BodyWeights.BodyWeights, {
              findByDate: () => Effect.succeed(existing),
              listRange: ({ input }) =>
                Effect.sync(() => {
                  ranges.push(input);

                  return [latest, older];
                }),
              save: ({ input }) =>
                Effect.sync(() => {
                  saved.push(input);

                  return new BodyWeights.SavedBodyWeightEntry({
                    bodyWeightEntry: updated,
                    previousBodyWeightEntry: existing,
                  });
                }),
              delete: ({ input }) =>
                Effect.sync(() => {
                  deleted.push(input);

                  return new BodyWeights.DeletedBodyWeightEntry({
                    bodyWeightEntry: updated,
                  });
                }),
            })
          )
        );
        const loaded = yield* Machine.waitFor(machine, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Logged")
        );

        expect(ranges).toEqual([
          { endDateKey: "2026-11-07", startDateKey: "2026-09-09" },
        ]);
        expect(loaded.state.value.weightInput).toBe("80.50");
        expect(loaded.state.value.entry?.weightKilograms).toBe(80.5);
        expect(loaded.state.value.previousEntry?.weightKilograms).toBe(81);

        yield* machine.send(DailyBodyWeightEvents.Edit());
        yield* machine.send(
          DailyBodyWeightEvents.ChangeWeight({ value: "70" })
        );
        yield* machine.send(DailyBodyWeightEvents.CancelEdit());
        const cancelled = yield* Machine.waitFor(machine, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Logged")
        );

        expect(cancelled.state.value.weightInput).toBe("80.50");

        yield* machine.send(DailyBodyWeightEvents.Edit());
        yield* machine.send(
          DailyBodyWeightEvents.ChangeWeight({ value: "79.25" })
        );
        yield* machine.send(DailyBodyWeightEvents.Save());
        const afterSave = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            DailyBodyWeightStates.matches(state, "Logged") &&
            state.value.entry?.weightKilograms === 79.25
        );

        expect(saved).toEqual([
          { dateKey: _dateKey, weightKilograms: "79.25" },
        ]);
        expect(afterSave.state.value).toMatchObject({
          message: null,
          weightInput: "79.25",
        });

        yield* machine.send(DailyBodyWeightEvents.Edit());
        yield* machine.send(DailyBodyWeightEvents.DeleteWeight());
        const afterDelete = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            DailyBodyWeightStates.matches(state, "Empty") &&
            state.value.entry === null
        );

        expect(deleted).toEqual([{ dateKey: _dateKey }]);
        expect(afterDelete.state.value).toMatchObject({
          message: null,
          weightInput: "",
        });
      }).pipe(Effect.scoped)
  );

  it.live("saves a weight typed with a decimal comma", () =>
    Effect.gen(function* () {
      const saved: string[] = [];
      const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
        dateKey: _dateKey,
      }).pipe(
        Effect.provide(_quietChanges),
        Effect.provide(
          Layer.mock(BodyWeights.BodyWeights, {
            findByDate: () => Effect.succeed(null),
            listRange: () => Effect.succeed([]),
            save: ({ input }) =>
              Effect.gen(function* () {
                saved.push(input.weightKilograms);
                const weight = Number(input.weightKilograms);
                if (Number.isNaN(weight)) {
                  return yield* _schemaError;
                }
                return new BodyWeights.SavedBodyWeightEntry({
                  bodyWeightEntry: yield* _entry({ weightKilograms: weight }),
                  previousBodyWeightEntry: null,
                });
              }).pipe(Effect.orDie),
          })
        )
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Empty")
      );

      yield* machine.send(DailyBodyWeightEvents.Edit());
      yield* machine.send(
        DailyBodyWeightEvents.ChangeWeight({ value: " 71,5 " })
      );
      yield* machine.send(DailyBodyWeightEvents.Save());
      const logged = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Logged")
      );

      expect(saved).toEqual(["71.5"]);
      expect(logged.state.value.entry?.weightKilograms).toBe(71.5);
    }).pipe(Effect.scoped)
  );

  it.live("reports validation and storage failures inline", () =>
    Effect.gen(function* () {
      const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
        dateKey: _dateKey,
      }).pipe(
        Effect.provide(_quietChanges),
        Effect.provide(
          Layer.mock(BodyWeights.BodyWeights, {
            findByDate: () => Effect.succeed(null),
            listRange: () => Effect.succeed([]),
            save: ({ input }) =>
              input.weightKilograms === "abc"
                ? _schemaError
                : Effect.fail(_storeError),
          })
        )
      );

      yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Empty")
      );
      yield* machine.send(DailyBodyWeightEvents.Edit());
      const empty = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Editing")
      );

      expect(empty.state.value.previousEntry).toBeNull();
      expect(
        yield* Machine.can(
          DailyBodyWeightMachine,
          empty.state,
          DailyBodyWeightEvents.DeleteWeight()
        )
      ).toBe(false);
      expect(
        yield* Machine.can(
          DailyBodyWeightMachine,
          empty.state,
          DailyBodyWeightEvents.Save()
        )
      ).toBe(false);

      yield* machine.send(DailyBodyWeightEvents.ChangeWeight({ value: "abc" }));
      yield* machine.send(DailyBodyWeightEvents.Save());
      const invalid = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          DailyBodyWeightStates.matches(state, "Editing") &&
          state.value.message !== null
      );

      expect(invalid.state.value.message).toBe(
        "Enter a positive weight in kilograms."
      );

      yield* machine.send(DailyBodyWeightEvents.ChangeWeight({ value: "80" }));
      const cleared = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.weightInput === "80"
      );

      expect(cleared.state.value.message).toBeNull();

      yield* machine.send(DailyBodyWeightEvents.Save());
      const failed = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          DailyBodyWeightStates.matches(state, "Editing") &&
          state.value.message !== null
      );

      expect(failed.state.value).toMatchObject({
        message: "Could not save this weight.",
        weightInput: "80",
      });
    }).pipe(Effect.scoped)
  );

  it.live(
    "shows a weight logged elsewhere, but keeps a weight being typed",
    () =>
      Effect.gen(function* () {
        const logged = yield* _entry({ weightKilograms: 72.4 });
        const stored: { entry: Domain.BodyWeightEntry | null } = {
          entry: null,
        };
        const start = (changes: Queue.Queue<void>) =>
          LocalMachine.start(DailyBodyWeightMachine, {
            dateKey: _dateKey,
          }).pipe(
            Effect.provide(
              Layer.succeed(DataChanges, { changes: Stream.fromQueue(changes) })
            ),
            Effect.provide(
              Layer.mock(BodyWeights.BodyWeights, {
                findByDate: () => Effect.sync(() => stored.entry),
                listRange: () => Effect.succeed([]),
              })
            )
          );

        const untouchedChanges = yield* Queue.unbounded<void>();
        const untouched = yield* start(untouchedChanges);
        yield* Machine.waitFor(untouched, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Empty")
        );
        stored.entry = logged;
        yield* Queue.offer(untouchedChanges, undefined);
        const shown = yield* Machine.waitFor(untouched, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Logged")
        );

        expect(shown.state.value).toMatchObject({
          entry: logged,
          weightInput: "72.40",
        });

        stored.entry = null;
        const typingChanges = yield* Queue.unbounded<void>();
        const typing = yield* start(typingChanges);
        yield* Machine.waitFor(typing, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Empty")
        );
        yield* typing.send(DailyBodyWeightEvents.Edit());
        yield* typing.send(DailyBodyWeightEvents.ChangeWeight({ value: "71" }));
        stored.entry = logged;
        yield* Queue.offer(typingChanges, undefined);
        const kept = yield* Machine.waitFor(
          typing,
          ({ state }) => state.value.entry !== null
        );

        expect(DailyBodyWeightStates.matches(kept.state, "Editing")).toBe(true);
        expect(kept.state.value.weightInput).toBe("71");
      }).pipe(Effect.scoped)
  );

  it.live(
    "says why a weight could not be saved or deleted and keeps the typed value",
    () =>
      Effect.gen(function* () {
        const existing = yield* _entry({ weightKilograms: 80.5 });
        const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
          dateKey: _dateKey,
        }).pipe(
          Effect.provide(_quietChanges),
          Effect.provide(
            Layer.mock(BodyWeights.BodyWeights, {
              findByDate: () => Effect.succeed(existing),
              listRange: () => Effect.succeed([]),
              save: () => Effect.fail(offlineStoreError()),
              delete: () => Effect.fail(serverStoreError()),
            })
          )
        );
        yield* Machine.waitFor(machine, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Logged")
        );

        yield* machine.send(DailyBodyWeightEvents.Edit());
        yield* machine.send(
          DailyBodyWeightEvents.ChangeWeight({ value: "79,4" })
        );
        yield* machine.send(DailyBodyWeightEvents.Save());
        const unsaved = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            DailyBodyWeightStates.matches(state, "Editing") &&
            state.value.message !== null
        );

        expect(unsaved.state.value).toMatchObject({
          message: offlineMessage,
          weightInput: "79,4",
        });

        yield* machine.send(DailyBodyWeightEvents.DeleteWeight());
        yield* Machine.waitFor(machine, ({ state }) =>
          DailyBodyWeightStates.matches(state, "Deleting")
        );
        const undeleted = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            DailyBodyWeightStates.matches(state, "Editing") &&
            state.value.message !== null
        );

        expect(undeleted.state.value).toMatchObject({
          message: serverErrorMessage,
          weightInput: "79,4",
        });
        expect(undeleted.state.value.entry?.weightKilograms).toBe(80.5);
      }).pipe(Effect.scoped)
  );

  it.live("cancels the sheet back to the reading or the empty chip", () =>
    Effect.gen(function* () {
      const existing = yield* _entry({ weightKilograms: 80.5 });
      const stored: { entry: Domain.BodyWeightEntry | null } = {
        entry: existing,
      };
      const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
        dateKey: _dateKey,
      }).pipe(
        Effect.provide(_quietChanges),
        Effect.provide(
          Layer.mock(BodyWeights.BodyWeights, {
            findByDate: () => Effect.sync(() => stored.entry),
            listRange: () => Effect.succeed([]),
            delete: () =>
              Effect.sync(() => {
                stored.entry = null;

                return new BodyWeights.DeletedBodyWeightEntry({
                  bodyWeightEntry: existing,
                });
              }),
          })
        )
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Logged")
      );

      yield* machine.send(DailyBodyWeightEvents.Edit());
      yield* machine.send(DailyBodyWeightEvents.ChangeWeight({ value: "70" }));
      yield* machine.send(DailyBodyWeightEvents.CancelEdit());
      const restored = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Logged")
      );

      expect(restored.state.value).toMatchObject({
        message: null,
        weightInput: "80.50",
      });

      yield* machine.send(DailyBodyWeightEvents.Edit());
      yield* machine.send(DailyBodyWeightEvents.DeleteWeight());
      yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Empty")
      );
      yield* machine.send(DailyBodyWeightEvents.Edit());
      yield* machine.send(DailyBodyWeightEvents.ChangeWeight({ value: "71" }));
      yield* machine.send(DailyBodyWeightEvents.CancelEdit());
      const empty = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Empty")
      );

      expect(empty.state.value).toMatchObject({
        entry: null,
        message: null,
        weightInput: "",
      });
    }).pipe(Effect.scoped)
  );

  it.live("shows a retryable load failure", () =>
    Effect.gen(function* () {
      const existing = yield* _entry({ weightKilograms: 81 });
      const attempts: number[] = [];
      const machine = yield* LocalMachine.start(DailyBodyWeightMachine, {
        dateKey: _dateKey,
      }).pipe(
        Effect.provide(_quietChanges),
        Effect.provide(
          Layer.mock(BodyWeights.BodyWeights, {
            findByDate: () =>
              Effect.suspend(() => {
                attempts.push(attempts.length);

                return attempts.length === 1
                  ? Effect.fail(_storeError)
                  : Effect.succeed(existing);
              }),
            listRange: () => Effect.succeed([]),
          })
        )
      );
      const failed = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Failed")
      );

      expect(failed.state.value.message).toBe(
        "Could not load the weight for this day."
      );

      yield* machine.send(DailyBodyWeightEvents.Retry());
      const loaded = yield* Machine.waitFor(machine, ({ state }) =>
        DailyBodyWeightStates.matches(state, "Logged")
      );

      expect(loaded.state.value).toMatchObject({
        message: null,
        weightInput: "81.00",
      });
    }).pipe(Effect.scoped)
  );
});
