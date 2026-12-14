import { describe, expect, it } from "@effect/vitest";
import {
  Domain,
  Foods,
  MealComparisons,
  MealEntries,
  Store,
} from "@mai/nutrition";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import {
  Effect,
  Exit,
  Layer,
  Option,
  Queue,
  Ref,
  Schema,
  Stream,
} from "effect";
import type { Href } from "expo-router";

import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  DailyLogRouteStates,
  shownWaterServings,
} from "@/machines/daily-log-machine";
import { DataChanges } from "@/machines/services/data-changes";
import { Navigation } from "@/machines/services/navigation";

const _dateKey = Domain.DateKey.make("2026-01-15");

const _plan = ({ id, name }: { readonly id: string; readonly name: string }) =>
  Schema.decodeEffect(Domain.Plan)({
    id,
    name,
    meals: [
      { id: "breakfast", name: "Breakfast", position: 0, createdAt: 100 },
    ],
    proteinTargetGrams: 120,
    carbsTargetGrams: 200,
    fatTargetGrams: 70,
    createdAt: 100,
  }).pipe(Effect.orDie);

const _fixtures = Effect.gen(function* () {
  const plan = yield* _plan({
    id: "22222222-2222-4222-8222-222222222222",
    name: "Default",
  });
  const otherPlan = yield* _plan({
    id: "33333333-3333-4333-8333-333333333333",
    name: "Training",
  });
  const dailyLog = yield* Schema.decodeEffect(Domain.DailyLog)({
    dateKey: _dateKey,
    planId: plan.id,
    createdAt: 100,
    updatedAt: 100,
  }).pipe(Effect.orDie);

  const previousEntry = yield* Schema.decodeEffect(Domain.CatalogMealEntry)({
    createdAt: 50,
    dateKey: "2026-01-14",
    foodId: "44444444-4444-4444-8444-444444444444",
    id: "55555555-5555-4555-8555-555555555555",
    mealId: "breakfast",
    nutritionMultiplier: 1,
    quantity: { _tag: "MeasuredFoodQuantity", amount: 100, unit: "g" },
    quantityAccuracy: "measured",
    updatedAt: 50,
  }).pipe(Effect.orDie);
  return {
    dailyLog,
    previousEntry,
    openedDay: new DailyLogs.OpenedDay({
      dailyLog,
      plans: [plan, otherPlan],
      selectedPlan: plan,
    }),
    otherPlan,
    plan,
    unrecordedDay: new DailyLogs.UnrecordedDay({
      dateKey: _dateKey,
      plans: [plan, otherPlan],
      selectedPlan: plan,
    }),
  };
});

type _Calls = {
  readonly open: DailyLogs.OpenDayInput[];
  readonly remove: DailyLogs.RemoveDayInput[];
  readonly replace: Href[];
  readonly reports: NutritionReports.GetNutritionReportRangeInput[];
  readonly setMode: DailyLogs.SetDayModeInput[];
  readonly setWaterServings: DailyLogs.SetWaterServingsInput[];
};

const _calls = (): _Calls => ({
  open: [],
  remove: [],
  replace: [],
  reports: [],
  setMode: [],
  setWaterServings: [],
});

const _dayWithWater = ({
  updatedAt,
  waterServings,
}: {
  readonly updatedAt: number;
  readonly waterServings: number | null;
}) =>
  Effect.gen(function* () {
    const { dailyLog, openedDay } = yield* _fixtures;
    const changed = yield* Schema.encodeEffect(Domain.DailyLog)(dailyLog).pipe(
      Effect.flatMap((encoded) =>
        Schema.decodeEffect(Domain.DailyLog)({
          ...encoded,
          updatedAt,
          waterServings,
        })
      ),
      Effect.orDie
    );

    return {
      dailyLog: changed,
      openedDay: new DailyLogs.OpenedDay({ ...openedDay, dailyLog: changed }),
    };
  });

const _servicesLayer = ({
  calls,
  open,
  failSetMode = false,
  changes = Stream.never,
  setWaterServings,
}: {
  readonly calls: _Calls;
  readonly changes?: Stream.Stream<void>;
  readonly setWaterServings?: () => Effect.Effect<
    Domain.DailyLog,
    Store.NutritionStoreError
  >;
  readonly open: (
    attempt: number
  ) => Effect.Effect<
    DailyLogs.Day,
    DailyLogs.NoMealPlans | Store.NutritionStoreError
  >;
  readonly failSetMode?: boolean;
}) =>
  Layer.provideMerge(
    NutritionViews.NutritionViews.layer,
    Layer.mergeAll(
      Layer.succeed(DataChanges, { changes }),
      Layer.mock(BodyWeights.BodyWeights, {
        findByDate: () => Effect.succeed(null),
        listRange: () => Effect.succeed([]),
      }),
      Layer.mock(DailyLogs.DailyLogs, {
        open: ({ input }) => {
          calls.open.push(input);

          return open(calls.open.length);
        },
        remove: ({ input }) =>
          Effect.gen(function* () {
            calls.remove.push(input);
            const { dailyLog, unrecordedDay } = yield* _fixtures;

            return new DailyLogs.RemovedDay({ dailyLog, day: unrecordedDay });
          }),
        setMode: ({ input }) =>
          Effect.gen(function* () {
            calls.setMode.push(input);

            if (failSetMode) {
              return yield* new Store.NutritionStoreError({ cause: "locked" });
            }

            const { dailyLog } = yield* _fixtures;

            return new DailyLogs.ChangedDayMode({
              dailyLog: new Domain.DailyLog({ ...dailyLog, mode: input.mode }),
            });
          }),
        setWaterServings: ({ input }) =>
          Effect.gen(function* () {
            calls.setWaterServings.push(input);

            if (setWaterServings !== undefined) {
              return new DailyLogs.ChangedWaterServings({
                dailyLog: yield* setWaterServings(),
              });
            }

            const { dailyLog } = yield* _fixtures;
            const waterServings =
              input.waterServings === null
                ? null
                : Domain.WaterServingCount.make(input.waterServings);

            return new DailyLogs.ChangedWaterServings({
              dailyLog: new Domain.DailyLog({ ...dailyLog, waterServings }),
            });
          }),
      }),
      Layer.mock(Foods.Foods, { getMany: () => Effect.succeed([]) }),
      Layer.mock(MealEntries.MealEntries, {
        listForDay: () => Effect.succeed([]),
        listRepeatSuggestions: () =>
          Effect.gen(function* () {
            const { previousEntry } = yield* _fixtures;

            return [
              {
                mealId: Domain.MealId.make("breakfast"),
                previous: {
                  dateKey: Domain.DateKey.make("2026-01-14"),
                  entries: [previousEntry],
                  mealName: "Breakfast",
                },
                usual: null,
              },
            ];
          }),
      }),
      Layer.mock(NutritionReports.NutritionReports, {
        getRange: ({ input }) =>
          Effect.gen(function* () {
            calls.reports.push(input);
            const { plan } = yield* _fixtures;

            return {
              activePlan: plan,
              days: [],
              endDateKey: Domain.DateKey.make(input.endDateKey),
              startDateKey: Domain.DateKey.make(input.startDateKey),
            };
          }),
      }),
      Layer.mock(Navigation, {
        replace: (href) => Effect.sync(() => calls.replace.push(href)),
      })
    )
  );

describe("DailyLogRouteMachine", () => {
  it.effect("starts by loading the requested day", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(DailyLogRouteMachine, {
        input: { dateKey: _dateKey },
        events: [DailyLogRouteEvents.Reload(), DailyLogRouteEvents.DeleteDay()],
      });

      yield* MachineTest.verify(DailyLogRouteMachine, trace);
      expect(DailyLogRouteStates.matches(trace.final, "Loading")).toBe(true);

      const coverage = MachineTest.coverage(DailyLogRouteMachine, trace);
      expect(coverage.transitions.definitions.hit).toBe(0);
      expect(
        coverage.transitions.definitions.misses
          .map(({ source, trigger }) =>
            trigger.type === "invoke"
              ? `${source} ${trigger.id} ${trigger.outcome}`
              : `${source} ${trigger.type === "event" ? trigger.event : trigger.type}`
          )
          .sort()
      ).toEqual([
        "Failed Reload",
        "Loading loadDailyLog done",
        "Loading loadDailyLog failure",
        "Ready reloadDay done",
        "Ready reloadDay element",
        "Ready.Deleting deleteDailyLog done",
        "Ready.Deleting deleteDailyLog failure",
        "Ready.Idle DeleteDay",
        "Ready.Idle Reload",
        "Ready.Idle SetDayMode",
        "Ready.Idle SetWaterServings",
        "Ready.SavingWater SetWaterServings",
        "Ready.SavingWater setWaterServings done",
        "Ready.SavingWater setWaterServings failure",
        "Ready.UpdatingMode setDailyLogMode done",
        "Ready.UpdatingMode setDailyLogMode failure",
        "Redirected redirectToNewPlan done",
      ]);
    })
  );

  it.live(
    "shows an unrecorded day without creating it, records it on the first write and deletes it when empty",
    () => {
      const calls = _calls();

      return Effect.gen(function* () {
        const { plan } = yield* _fixtures;
        const route = yield* LocalMachine.start(DailyLogRouteMachine, {
          dateKey: _dateKey,
        });
        const unrecorded = yield* Machine.waitFor(route, ({ state }) =>
          DailyLogRouteStates.matches(state, "Ready.Idle")
        );

        expect(
          Option.map(
            DailyLogRouteStates.get(unrecorded.state, "Ready"),
            ({ data }) => ({
              dailyLog: data.dailyLog,
              planId: data.plan.id,
            })
          )
        ).toEqual(Option.some({ dailyLog: null, planId: plan.id }));
        expect(
          yield* Machine.can(
            DailyLogRouteMachine,
            unrecorded.state,
            DailyLogRouteEvents.DeleteDay()
          )
        ).toBe(false);

        yield* route.send(DailyLogRouteEvents.SetDayMode({ mode: "fasting" }));
        const recorded = yield* Machine.waitFor(
          route,
          ({ state }) =>
            calls.setMode.length === 1 &&
            DailyLogRouteStates.matches(state, "Ready.Idle")
        );

        expect(
          Option.map(
            DailyLogRouteStates.get(recorded.state, "Ready"),
            ({ data }) => data.dailyLog?.mode
          )
        ).toEqual(Option.some("fasting"));
        expect(
          yield* Machine.can(
            DailyLogRouteMachine,
            recorded.state,
            DailyLogRouteEvents.DeleteDay()
          )
        ).toBe(true);

        yield* route.send(DailyLogRouteEvents.DeleteDay());
        const deleted = yield* Machine.waitFor(
          route,
          ({ state }) =>
            calls.remove.length === 1 &&
            DailyLogRouteStates.matches(state, "Ready.Idle")
        );

        expect(calls.remove).toEqual([{ dateKey: _dateKey }]);
        expect(
          Option.map(
            DailyLogRouteStates.get(deleted.state, "Ready"),
            ({ data }) => data.dailyLog
          )
        ).toEqual(Option.some(null));
      }).pipe(
        Effect.provide(
          _servicesLayer({
            calls,
            open: () =>
              Effect.map(_fixtures, ({ unrecordedDay }) => unrecordedDay),
          })
        ),
        Effect.scoped
      );
    }
  );

  it.live("reloads the shown day when the server data changes", () => {
    const calls = _calls();

    return Effect.gen(function* () {
      const changes = yield* Queue.unbounded<void>();

      yield* Effect.gen(function* () {
        const route = yield* LocalMachine.start(DailyLogRouteMachine, {
          dateKey: _dateKey,
        });
        const before = yield* Machine.waitFor(route, ({ state }) =>
          DailyLogRouteStates.matches(state, "Ready.Idle")
        );
        expect(
          Option.map(
            DailyLogRouteStates.get(before.state, "Ready"),
            ({ data }) => data.dailyLog
          )
        ).toEqual(Option.some(null));

        yield* Queue.offer(changes, undefined);
        const after = yield* Machine.waitFor(route, ({ state }) =>
          Option.exists(
            DailyLogRouteStates.get(state, "Ready"),
            ({ data }) => data.dailyLog !== null
          )
        );

        expect(DailyLogRouteStates.matches(after.state, "Ready.Idle")).toBe(
          true
        );
        expect(calls.open).toHaveLength(2);
      }).pipe(
        Effect.provide(
          _servicesLayer({
            calls,
            changes: Stream.fromQueue(changes),
            open: (attempt) =>
              Effect.map(_fixtures, ({ openedDay, unrecordedDay }) =>
                attempt === 1 ? unrecordedDay : openedDay
              ),
          })
        )
      );
    }).pipe(Effect.scoped);
  });

  it.live(
    "loads a recorded day with meal comparisons from the lookback range",
    () => {
      const calls = _calls();

      return Effect.gen(function* () {
        const route = yield* LocalMachine.start(DailyLogRouteMachine, {
          dateKey: _dateKey,
        });
        yield* Machine.waitFor(route, ({ state }) =>
          DailyLogRouteStates.matches(state, "Ready.Idle")
        );

        expect(calls.open).toEqual([{ dateKey: _dateKey }]);
        expect(calls.reports).toEqual([
          {
            startDateKey: `2026-01-${String(15 - MealComparisons.LOOKBACK_DAYS).padStart(2, "0")}`,
            endDateKey: "2026-01-14",
          },
        ]);
      }).pipe(
        Effect.provide(
          _servicesLayer({
            calls,
            open: () => Effect.map(_fixtures, ({ openedDay }) => openedDay),
          })
        ),
        Effect.scoped
      );
    }
  );

  it.live("updates water and keeps the day once water is recorded", () => {
    const calls = _calls();

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(DailyLogRouteMachine, {
        dateKey: _dateKey,
      });
      yield* Machine.waitFor(route, ({ state }) =>
        DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      yield* route.send(
        DailyLogRouteEvents.SetWaterServings({
          waterServings: Domain.WaterServingCount.make(4),
        })
      );
      const updated = yield* Machine.waitFor(
        route,
        ({ state }) =>
          calls.setWaterServings.length === 1 &&
          DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      expect(calls.setWaterServings).toEqual([
        { dateKey: _dateKey, waterServings: 4 },
      ]);
      expect(
        Option.map(
          DailyLogRouteStates.get(updated.state, "Ready"),
          ({ data }) => data.dailyLog?.waterServings
        )
      ).toEqual(Option.some(4));
      expect(
        yield* Machine.can(
          DailyLogRouteMachine,
          updated.state,
          DailyLogRouteEvents.DeleteDay()
        )
      ).toBe(false);
    }).pipe(
      Effect.provide(
        _servicesLayer({
          calls,
          open: () => Effect.map(_fixtures, ({ openedDay }) => openedDay),
        })
      ),
      Effect.scoped
    );
  });

  it.live(
    "keeps rapid water taps steady while writes and reloads are in flight",
    () => {
      const calls = _calls();
      const water = (count: number) => Domain.WaterServingCount.make(count);

      return Effect.gen(function* () {
        const changes = yield* Queue.unbounded<void>();
        const replies =
          yield* Queue.unbounded<
            Exit.Exit<Domain.DailyLog, Store.NutritionStoreError>
          >();
        const initial = yield* _dayWithWater({
          updatedAt: 100,
          waterServings: 2,
        });
        const serverDay = yield* Ref.make(initial.openedDay);

        yield* Effect.gen(function* () {
          const route = yield* LocalMachine.start(DailyLogRouteMachine, {
            dateKey: _dateKey,
          });
          const shown: (number | null)[] = [];

          yield* route.changes.pipe(
            Stream.runForEach(({ state }) =>
              Effect.sync(() => {
                if (DailyLogRouteStates.matches(state, "Ready")) {
                  shown.push(shownWaterServings(state));
                }
              })
            ),
            Effect.forkScoped
          );
          yield* Machine.waitFor(route, ({ state }) =>
            DailyLogRouteStates.matches(state, "Ready.Idle")
          );

          const reloadWith = (
            day: Effect.Effect<{ readonly openedDay: DailyLogs.OpenedDay }>
          ) =>
            Effect.gen(function* () {
              const loads = calls.open.length;
              const { openedDay } = yield* day;

              yield* Ref.set(serverDay, openedDay);
              yield* Queue.offer(changes, undefined);
              yield* Machine.waitFor(
                route,
                () => calls.open.length === loads + 1
              );
              yield* Effect.sleep("30 millis");
            });

          yield* route.send(
            DailyLogRouteEvents.SetWaterServings({ waterServings: water(3) })
          );
          yield* route.send(
            DailyLogRouteEvents.SetWaterServings({ waterServings: water(4) })
          );
          yield* route.send(
            DailyLogRouteEvents.SetWaterServings({ waterServings: water(5) })
          );
          yield* Machine.waitFor(
            route,
            ({ state }) =>
              calls.setWaterServings.length === 1 &&
              shownWaterServings(state) === 5
          );

          yield* reloadWith(
            _dayWithWater({ updatedAt: 100, waterServings: 2 })
          );
          expect(shownWaterServings((yield* route.snapshot).state)).toBe(5);

          yield* Queue.offer(
            replies,
            Exit.succeed(
              (yield* _dayWithWater({ updatedAt: 200, waterServings: 3 }))
                .dailyLog
            )
          );
          yield* Machine.waitFor(route, ({ state }) =>
            Option.exists(
              DailyLogRouteStates.get(state, "Ready.SavingWater"),
              ({ sending }) => sending === 5
            )
          );

          yield* reloadWith(
            _dayWithWater({ updatedAt: 200, waterServings: 3 })
          );
          expect(shownWaterServings((yield* route.snapshot).state)).toBe(5);

          yield* Queue.offer(
            replies,
            Exit.succeed(
              (yield* _dayWithWater({ updatedAt: 300, waterServings: 5 }))
                .dailyLog
            )
          );
          yield* Machine.waitFor(route, ({ state }) =>
            DailyLogRouteStates.matches(state, "Ready.Idle")
          );

          yield* reloadWith(
            _dayWithWater({ updatedAt: 200, waterServings: 3 })
          );
          const settled = yield* route.snapshot;

          expect(DailyLogRouteStates.matches(settled.state, "Ready.Idle")).toBe(
            true
          );
          expect(shownWaterServings(settled.state)).toBe(5);
          expect(calls.setWaterServings).toEqual([
            { dateKey: _dateKey, waterServings: 3 },
            { dateKey: _dateKey, waterServings: 5 },
          ]);
          expect(shown.slice(shown.indexOf(5))).toEqual(
            shown.slice(shown.indexOf(5)).map(() => 5)
          );
          expect(
            shown.every(
              (value, index) =>
                index === 0 || (value ?? 0) >= (shown[index - 1] ?? 0)
            )
          ).toBe(true);

          yield* reloadWith(
            _dayWithWater({ updatedAt: 400, waterServings: 6 })
          );
          expect(shownWaterServings((yield* route.snapshot).state)).toBe(6);
        }).pipe(
          Effect.provide(
            _servicesLayer({
              calls,
              changes: Stream.fromQueue(changes),
              open: () => Ref.get(serverDay),
              setWaterServings: () => Effect.flatten(Queue.take(replies)),
            })
          )
        );
      }).pipe(Effect.scoped);
    }
  );

  it.live(
    "restores the server water and reports a failed write without sending queued taps",
    () => {
      const calls = _calls();
      const water = (count: number) => Domain.WaterServingCount.make(count);

      return Effect.gen(function* () {
        const replies =
          yield* Queue.unbounded<
            Exit.Exit<Domain.DailyLog, Store.NutritionStoreError>
          >();
        const { openedDay } = yield* _dayWithWater({
          updatedAt: 100,
          waterServings: 2,
        });

        yield* Effect.gen(function* () {
          const route = yield* LocalMachine.start(DailyLogRouteMachine, {
            dateKey: _dateKey,
          });
          yield* Machine.waitFor(route, ({ state }) =>
            DailyLogRouteStates.matches(state, "Ready.Idle")
          );

          yield* route.send(
            DailyLogRouteEvents.SetWaterServings({ waterServings: water(3) })
          );
          yield* route.send(
            DailyLogRouteEvents.SetWaterServings({ waterServings: water(4) })
          );
          yield* Machine.waitFor(
            route,
            ({ state }) => shownWaterServings(state) === 4
          );

          yield* Queue.offer(
            replies,
            Exit.fail(new Store.NutritionStoreError({ cause: "locked" }))
          );
          const failed = yield* Machine.waitFor(route, ({ state }) =>
            DailyLogRouteStates.matches(state, "Ready.Idle")
          );

          expect(shownWaterServings(failed.state)).toBe(2);
          expect(
            Option.map(
              DailyLogRouteStates.get(failed.state, "Ready"),
              ({ message }) => message
            )
          ).toEqual(
            Option.some("Could not update daily water. Please try again.")
          );
          expect(calls.setWaterServings).toEqual([
            { dateKey: _dateKey, waterServings: 3 },
          ]);
        }).pipe(
          Effect.provide(
            _servicesLayer({
              calls,
              open: () => Effect.succeed(openedDay),
              setWaterServings: () => Effect.flatten(Queue.take(replies)),
            })
          )
        );
      }).pipe(Effect.scoped);
    }
  );

  it.live("keeps the day and reports a failed mode change", () => {
    const calls = _calls();

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(DailyLogRouteMachine, {
        dateKey: _dateKey,
      });
      yield* Machine.waitFor(route, ({ state }) =>
        DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      yield* route.send(DailyLogRouteEvents.SetDayMode({ mode: "fasting" }));
      const failed = yield* Machine.waitFor(
        route,
        ({ state }) =>
          calls.setMode.length === 1 &&
          DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      expect(calls.setMode).toEqual([{ dateKey: _dateKey, mode: "fasting" }]);
      expect(
        Option.map(
          DailyLogRouteStates.get(failed.state, "Ready"),
          ({ data, message }) => ({ mode: data.dailyLog?.mode, message })
        )
      ).toEqual(
        Option.some({
          message: "Could not change this day mode. Please try again.",
          mode: "eating",
        })
      );
    }).pipe(
      Effect.provide(
        _servicesLayer({
          calls,
          failSetMode: true,
          open: () => Effect.map(_fixtures, ({ openedDay }) => openedDay),
        })
      ),
      Effect.scoped
    );
  });

  it.live("changes the day mode", () => {
    const calls = _calls();

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(DailyLogRouteMachine, {
        dateKey: _dateKey,
      });
      yield* Machine.waitFor(route, ({ state }) =>
        DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      yield* route.send(DailyLogRouteEvents.SetDayMode({ mode: "fasting" }));
      const changed = yield* Machine.waitFor(
        route,
        ({ state }) =>
          calls.setMode.length === 1 &&
          DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      expect(
        Option.map(
          DailyLogRouteStates.get(changed.state, "Ready"),
          ({ data }) => data.dailyLog?.mode
        )
      ).toEqual(Option.some("fasting"));
    }).pipe(
      Effect.provide(
        _servicesLayer({
          calls,
          open: () => Effect.map(_fixtures, ({ openedDay }) => openedDay),
        })
      ),
      Effect.scoped
    );
  });

  it.live("redirects to plan creation when there are no meal plans", () => {
    const calls = _calls();

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(DailyLogRouteMachine, {
        dateKey: _dateKey,
      });
      yield* Machine.waitFor(
        route,
        ({ state }) =>
          calls.replace.length === 1 &&
          DailyLogRouteStates.matches(state, "Redirected")
      );

      expect(calls.replace).toEqual([
        { pathname: "/plans/new", params: { dateKey: _dateKey } },
      ]);
    }).pipe(
      Effect.provide(
        _servicesLayer({
          calls,
          open: () =>
            Effect.fail(new DailyLogs.NoMealPlans({ dateKey: _dateKey })),
        })
      ),
      Effect.scoped
    );
  });

  it.live("shows a load failure and reloads the day", () => {
    const calls = _calls();
    const failure = new Store.NutritionStoreError({ cause: "unavailable" });

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(DailyLogRouteMachine, {
        dateKey: _dateKey,
      });
      const failed = yield* Machine.waitFor(route, ({ state }) =>
        DailyLogRouteStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          DailyLogRouteStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(Option.some(failure.message));

      yield* route.send(DailyLogRouteEvents.Reload());
      yield* Machine.waitFor(route, ({ state }) =>
        DailyLogRouteStates.matches(state, "Ready.Idle")
      );

      expect(calls.open.length).toBe(2);
    }).pipe(
      Effect.provide(
        _servicesLayer({
          calls,
          open: (attempt) =>
            attempt === 1
              ? Effect.fail(failure)
              : Effect.map(_fixtures, ({ openedDay }) => openedDay),
        })
      ),
      Effect.scoped
    );
  });
});
