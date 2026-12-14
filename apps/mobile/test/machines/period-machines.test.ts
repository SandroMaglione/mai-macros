import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";
import * as BodyWeightReports from "@mai/nutrition/services/body-weight-reports";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import { DataChanges } from "@/machines/services/data-changes";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Option, Schema, Stream } from "effect";

import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { offlineMessage, offlineStoreError } from "./remote-failures.ts";
import {
  MonthPeriodEvents,
  MonthPeriodMachine,
  MonthPeriodStates,
  latestIntakeAverage,
} from "@/machines/month-period-machine";
import {
  WeekPeriodEvents,
  WeekPeriodMachine,
  WeekPeriodStates,
} from "@/machines/week-period-machine";

const _plan = Schema.decodeEffect(Domain.Plan)({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Default",
  meals: [{ id: "breakfast", name: "Breakfast", position: 0, createdAt: 100 }],
  proteinTargetGrams: 100,
  carbsTargetGrams: 200,
  fatTargetGrams: 60,
  createdAt: 100,
});

type _Range = { readonly endDateKey: string; readonly startDateKey: string };

type _Calls = {
  readonly nutrition: _Range[];
  readonly setMode: DailyLogs.SetDayModeInput[];
  readonly weight: _Range[];
  unreachable: boolean;
};

const _calls = (): _Calls => ({
  nutrition: [],
  setMode: [],
  unreachable: false,
  weight: [],
});

const _layer = ({
  calls,
  noPlans = false,
}: {
  readonly calls: _Calls;
  readonly noPlans?: boolean;
}) =>
  Layer.mergeAll(
    Layer.succeed(DataChanges, { changes: Stream.never }),
    Layer.mock(NutritionReports.NutritionReports, {
      getRange: ({ input }) =>
        Effect.gen(function* () {
          calls.nutrition.push(input);

          if (calls.unreachable) {
            return yield* offlineStoreError();
          }

          if (noPlans) {
            return yield* new NutritionReports.NoNutritionReportPlans();
          }

          return {
            activePlan: yield* Effect.orDie(_plan),
            days: [],
            endDateKey: Domain.DateKey.make(input.endDateKey),
            startDateKey: Domain.DateKey.make(input.startDateKey),
          };
        }),
    }),
    Layer.mock(BodyWeightReports.BodyWeightReports, {
      getRange: ({ input }) =>
        Effect.sync(() => {
          calls.weight.push(input);

          return {
            cleanedEntries: [],
            endDateKey: Domain.DateKey.make(input.endDateKey),
            entries: [],
            insights: [],
            latestEntry: null,
            outliers: [],
            stableTrendPoints: [],
            startDateKey: Domain.DateKey.make(input.startDateKey),
            trendPoints: [],
            weightedWeightKilograms: null,
          };
        }),
    }),
    Layer.mock(DailyLogs.DailyLogs, {
      setMode: ({ input }) =>
        Effect.gen(function* () {
          calls.setMode.push(input);
          if (calls.unreachable) {
            return yield* offlineStoreError();
          }
          const plan = yield* Effect.orDie(_plan);
          const dailyLog = yield* Schema.decodeEffect(Domain.DailyLog)({
            createdAt: 100,
            dateKey: input.dateKey,
            mode: input.mode,
            planId: plan.id,
            updatedAt: 100,
          }).pipe(Effect.orDie);

          return new DailyLogs.ChangedDayMode({ dailyLog });
        }),
    })
  );

const _anchor = Domain.DateKey.make("2026-12-10");

describe("WeekPeriodMachine", () => {
  it.effect(
    "starts by loading the week and waits before accepting events",
    () =>
      Effect.gen(function* () {
        const trace = yield* MachineTest.run(WeekPeriodMachine, {
          input: { anchorDateKey: _anchor },
          events: [
            WeekPeriodEvents.Refresh(),
            WeekPeriodEvents.MarkFasting({ dateKey: _anchor }),
          ],
        });

        yield* MachineTest.verify(WeekPeriodMachine, trace);
        expect(WeekPeriodStates.matches(trace.final, "Week.Loading")).toBe(
          true
        );
        expect(trace.final.value).toMatchObject({ anchorDateKey: _anchor });
      })
  );

  it.live("loads the Monday to Sunday week that contains the anchor", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));
      const ready = yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );

      expect(calls.nutrition).toEqual([
        { endDateKey: "2026-12-13", startDateKey: "2026-12-07" },
      ]);
      expect(calls.weight).toEqual([
        { endDateKey: "2026-12-13", startDateKey: "2026-11-23" },
      ]);
      expect(
        Option.map(
          WeekPeriodStates.get(ready.state, "Week.Ready"),
          ({ summary }) => summary.days.map((day) => day.dateKey)
        )
      ).toEqual(
        Option.some([
          "2026-12-07",
          "2026-12-08",
          "2026-12-09",
          "2026-12-10",
          "2026-12-11",
          "2026-12-12",
          "2026-12-13",
        ])
      );
    }).pipe(Effect.scoped)
  );

  it.live("moves a week at a time from the anchor", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );
      yield* machine.send(WeekPeriodEvents.PreviousWeek());
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.get(state, "Week").pipe(
          Option.exists(({ weekOffset }) => weekOffset === -1)
        )
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );
      yield* machine.send(WeekPeriodEvents.NextWeek());
      yield* machine.send(WeekPeriodEvents.NextWeek());
      const ready = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.Ready.Idle") &&
          WeekPeriodStates.get(state, "Week").pipe(
            Option.exists(({ weekOffset }) => weekOffset === 1)
          )
      );

      expect(calls.nutrition.at(1)).toEqual({
        endDateKey: "2026-12-06",
        startDateKey: "2026-11-30",
      });
      expect(calls.nutrition.at(-1)).toEqual({
        endDateKey: "2026-12-20",
        startDateKey: "2026-12-14",
      });
      expect(
        Option.map(
          WeekPeriodStates.get(ready.state, "Week.Ready"),
          ({ summary }) => summary.startDateKey
        )
      ).toEqual(Option.some("2026-12-14"));
    }).pipe(Effect.scoped)
  );

  it.live("shows the week of a chosen date from offset zero", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );
      yield* machine.send(WeekPeriodEvents.PreviousWeek());
      yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.Ready.Idle") &&
          WeekPeriodStates.get(state, "Week").pipe(
            Option.exists(({ weekOffset }) => weekOffset === -1)
          )
      );
      yield* machine.send(
        WeekPeriodEvents.ShowDate({
          dateKey: Domain.DateKey.make("2026-11-04"),
        })
      );
      const ready = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.Ready.Idle") &&
          state.value.anchorDateKey === "2026-11-04"
      );

      expect(
        WeekPeriodStates.get(ready.state, "Week").pipe(
          Option.map(({ weekOffset }) => weekOffset)
        )
      ).toEqual(Option.some(0));
      expect(calls.nutrition.at(-1)).toEqual({
        endDateKey: "2026-11-08",
        startDateKey: "2026-11-02",
      });
    }).pipe(Effect.scoped)
  );

  it.live("marks a day as fasting and reloads the week", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));

      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );
      yield* machine.send(
        WeekPeriodEvents.MarkFasting({
          dateKey: Domain.DateKey.make("2026-12-08"),
        })
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.MarkingFasting")
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );

      expect(calls.setMode).toEqual([
        { dateKey: "2026-12-08", mode: "fasting" },
      ]);
      expect(calls.nutrition).toHaveLength(2);
    }).pipe(Effect.scoped)
  );

  it.live("keeps the loaded week when a refresh cannot reach the server", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );

      calls.unreachable = true;
      yield* machine.send(WeekPeriodEvents.Refresh());
      const kept = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.Ready.Idle") &&
          calls.nutrition.length === 2
      );

      expect(
        Option.map(
          WeekPeriodStates.get(kept.state, "Week.Ready"),
          ({ notice, summary }) => [notice, summary.startDateKey]
        )
      ).toEqual(Option.some([null, "2026-12-07"]));
    }).pipe(Effect.scoped)
  );

  it.live("says why marking a fasting day failed", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls })));
      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.Ready.Idle")
      );

      calls.unreachable = true;
      yield* machine.send(
        WeekPeriodEvents.MarkFasting({
          dateKey: Domain.DateKey.make("2026-12-08"),
        })
      );
      const failed = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.Ready.Idle") &&
          calls.setMode.length === 1
      );

      expect(
        Option.map(
          WeekPeriodStates.get(failed.state, "Week.Ready"),
          ({ notice }) => notice
        )
      ).toEqual(Option.some(offlineMessage));
    }).pipe(Effect.scoped)
  );

  it.live("asks for a plan when none exists and retries on refresh", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(WeekPeriodMachine, {
        anchorDateKey: _anchor,
      }).pipe(Effect.provide(_layer({ calls, noPlans: true })));

      yield* Machine.waitFor(machine, ({ state }) =>
        WeekPeriodStates.matches(state, "Week.NoPlans")
      );
      yield* machine.send(WeekPeriodEvents.Refresh());
      yield* Machine.waitFor(
        machine,
        ({ state }) =>
          WeekPeriodStates.matches(state, "Week.NoPlans") &&
          calls.nutrition.length === 2
      );
    }).pipe(Effect.scoped)
  );
});

describe("latestIntakeAverage", () => {
  const _point = ({
    average,
    dateKey,
  }: {
    readonly average: number | null;
    readonly dateKey: string;
  }) => ({
    average,
    dateKey: Domain.DateKey.make(dateKey),
    dayCount: average === null ? 0 : 7,
  });

  it("takes the last day that has an average, skipping trailing gaps", () => {
    expect(
      latestIntakeAverage({
        intakeAverages: [
          _point({ average: 2100, dateKey: "2026-12-10" }),
          _point({ average: 2150.5, dateKey: "2026-12-11" }),
          _point({ average: null, dateKey: "2026-12-12" }),
          _point({ average: null, dateKey: "2026-12-13" }),
        ],
      })
    ).toEqual({ average: 2150.5, dateKey: "2026-12-11" });
  });

  it("has nothing to show when no day has an average", () => {
    expect(
      latestIntakeAverage({
        intakeAverages: [_point({ average: null, dateKey: "2026-12-13" })],
      })
    ).toBeNull();
    expect(latestIntakeAverage({ intakeAverages: [] })).toBeNull();
  });
});

describe("MonthPeriodMachine", () => {
  it.effect("starts by loading the selected range", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(MonthPeriodMachine, {
        input: { rangeDayCount: 90 },
        events: [
          MonthPeriodEvents.Refresh(),
          MonthPeriodEvents.SelectRange({ rangeDayCount: 90 }),
        ],
      });

      yield* MachineTest.verify(MonthPeriodMachine, trace);
      expect(MonthPeriodStates.matches(trace.final, "Range.Loading")).toBe(
        true
      );
    })
  );

  it.live(
    "loads the range ending today with six earlier days for the first averages",
    () =>
      Effect.gen(function* () {
        const calls = _calls();
        const machine = yield* LocalMachine.start(MonthPeriodMachine, {
          rangeDayCount: 30,
        }).pipe(Effect.provide(_layer({ calls })));
        const ready = yield* Machine.waitFor(machine, ({ state }) =>
          MonthPeriodStates.matches(state, "Range.Ready.Idle")
        );
        const today = todayDateKey();
        const start = shiftDateKey({ dateKey: today, days: -29 });

        expect(calls.nutrition).toEqual([
          {
            endDateKey: today,
            startDateKey: shiftDateKey({ dateKey: start, days: -6 }),
          },
        ]);
        expect(calls.weight).toEqual([
          {
            endDateKey: today,
            startDateKey: shiftDateKey({ dateKey: start, days: -14 }),
          },
        ]);
        expect(
          Option.map(
            MonthPeriodStates.get(ready.state, "Range.Ready"),
            ({ view }) => [
              view.summary.startDateKey,
              view.summary.dayAccounting.calendarDayCount,
              view.intakeAverages.length,
              view.intakeAverages[0]?.dateKey,
            ]
          )
        ).toEqual(Option.some([start, 30, 30, start]));
      }).pipe(Effect.scoped)
  );

  it.live("keeps the loaded range when a refresh cannot reach the server", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(MonthPeriodMachine, {
        rangeDayCount: 30,
      }).pipe(Effect.provide(_layer({ calls })));
      yield* Machine.waitFor(machine, ({ state }) =>
        MonthPeriodStates.matches(state, "Range.Ready.Idle")
      );

      calls.unreachable = true;
      yield* machine.send(MonthPeriodEvents.Refresh());
      const kept = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          MonthPeriodStates.matches(state, "Range.Ready.Idle") &&
          calls.nutrition.length === 2
      );

      expect(
        Option.map(
          MonthPeriodStates.get(kept.state, "Range.Ready"),
          ({ view }) => view.summary.dayAccounting.calendarDayCount
        )
      ).toEqual(Option.some(30));
    }).pipe(Effect.scoped)
  );

  it.live("reloads when another range is selected", () =>
    Effect.gen(function* () {
      const calls = _calls();
      const machine = yield* LocalMachine.start(MonthPeriodMachine, {
        rangeDayCount: 30,
      }).pipe(Effect.provide(_layer({ calls })));

      yield* Machine.waitFor(machine, ({ state }) =>
        MonthPeriodStates.matches(state, "Range.Ready.Idle")
      );
      yield* machine.send(
        MonthPeriodEvents.SelectRange({ rangeDayCount: 365 })
      );
      const ready = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          MonthPeriodStates.matches(state, "Range.Ready.Idle") &&
          calls.nutrition.length === 2
      );

      expect(
        Option.map(
          MonthPeriodStates.get(ready.state, "Range.Ready"),
          ({ view }) => view.summary.dayAccounting.calendarDayCount
        )
      ).toEqual(Option.some(365));
    }).pipe(Effect.scoped)
  );
});
