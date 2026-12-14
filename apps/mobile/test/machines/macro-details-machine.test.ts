import { describe, expect, it } from "@effect/vitest";
import { Domain, Foods, MealEntries, Store } from "@mai/nutrition";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Array, Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import type { Href } from "expo-router";

import {
  MacroDetailsRouteEvents,
  MacroDetailsRouteMachine,
  MacroDetailsRouteStates,
  MacroDetailsSelectionEvents,
  MacroDetailsSelectionMachine,
} from "@/machines/macro-details-machine";
import { DataChanges } from "@/machines/services/data-changes";
import { Navigation } from "@/machines/services/navigation";

const _dateKey = Domain.DateKey.make("2026-01-15");

const _fixtures = Effect.gen(function* () {
  const plan = yield* Schema.decodeEffect(Domain.Plan)({
    id: "22222222-2222-4222-8222-222222222222",
    name: "Default",
    meals: [
      { id: "breakfast", name: "Breakfast", position: 0, createdAt: 100 },
    ],
    proteinTargetGrams: 120,
    carbsTargetGrams: 200,
    fatTargetGrams: 70,
    createdAt: 100,
  });
  const dailyLog = yield* Schema.decodeEffect(Domain.DailyLog)({
    dateKey: _dateKey,
    planId: plan.id,
    createdAt: 100,
    updatedAt: 100,
  });

  return { dailyLog, plan };
}).pipe(Effect.orDie);

const _servicesLayer = ({
  changes = Stream.never,
  day,
  replaced,
}: {
  readonly changes?: Stream.Stream<void>;
  readonly day: Effect.Effect<
    DailyLogs.Day,
    DailyLogs.NoMealPlans | Store.NutritionStoreError
  >;
  readonly replaced: Href[];
}) =>
  Layer.provideMerge(
    NutritionViews.NutritionViews.layer,
    Layer.mergeAll(
      Layer.succeed(DataChanges, { changes }),
      Layer.mock(DailyLogs.DailyLogs, { open: () => day }),
      Layer.mock(Foods.Foods, { getMany: () => Effect.succeed([]) }),
      Layer.mock(MealEntries.MealEntries, {
        listForDay: () => Effect.succeed([]),
        listRepeatSuggestions: () => Effect.succeed([]),
      }),
      Layer.mock(NutritionReports.NutritionReports, {
        getRange: ({ input }) =>
          Effect.map(_fixtures, ({ plan }) => ({
            activePlan: plan,
            days: [],
            endDateKey: Domain.DateKey.make(input.endDateKey),
            startDateKey: Domain.DateKey.make(input.startDateKey),
          })),
      }),
      Layer.mock(Navigation, {
        replace: (href) => Effect.sync(() => replaced.push(href)),
      })
    )
  );

const _openedDay = Effect.map(
  _fixtures,
  ({ dailyLog, plan }) =>
    new DailyLogs.OpenedDay({ dailyLog, plans: [plan], selectedPlan: plan })
);

describe("MacroDetailsRouteMachine", () => {
  it.effect("starts by loading the requested meal", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(MacroDetailsRouteMachine, {
        input: { dateKey: _dateKey, meal: Domain.MealId.make("breakfast") },
        events: [MacroDetailsRouteEvents.Reload()],
      });

      yield* MachineTest.verify(MacroDetailsRouteMachine, trace);
      expect(MacroDetailsRouteStates.matches(trace.final, "Loading")).toBe(
        true
      );

      const coverage = MachineTest.coverage(MacroDetailsRouteMachine, trace);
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
        "Loading loadMacroDetails done",
        "Loading loadMacroDetails failure",
        "Ready Reload",
        "Ready reloadMacroDetails done",
        "Ready reloadMacroDetails element",
        "Redirected redirectToNewPlan done",
      ]);
    })
  );

  it.live("loads the details of a meal", () =>
    Effect.gen(function* () {
      const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
        dateKey: _dateKey,
        meal: Domain.MealId.make("breakfast"),
      });
      const ready = yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Ready")
      );

      expect(
        Option.map(
          MacroDetailsRouteStates.get(ready.state, "Ready"),
          ({ data }) => ({
            comparison: data.comparison,
            dateKey: data.dateKey,
            meal: data.meal,
            mealLabel: data.mealLabel,
          })
        )
      ).toEqual(
        Option.some({
          comparison: null,
          dateKey: _dateKey,
          meal: "breakfast",
          mealLabel: "Breakfast",
        })
      );

      yield* route.send(MacroDetailsRouteEvents.Reload());
      yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Ready")
      );
    }).pipe(
      Effect.provide(_servicesLayer({ day: _openedDay, replaced: [] })),
      Effect.scoped
    )
  );

  it.live("refreshes the meal when the server data changes", () => {
    const opened: string[] = [];

    return Effect.gen(function* () {
      const changes = yield* Queue.unbounded<void>();

      yield* Effect.gen(function* () {
        const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
          dateKey: _dateKey,
          meal: Domain.MealId.make("breakfast"),
        });
        yield* Machine.waitFor(route, ({ state }) =>
          MacroDetailsRouteStates.matches(state, "Ready")
        );

        yield* Queue.offer(changes, undefined);
        const after = yield* Machine.waitFor(route, ({ state }) =>
          Option.exists(
            MacroDetailsRouteStates.get(state, "Ready"),
            ({ data }) => data.mealLabel === "Morning"
          )
        );

        expect(MacroDetailsRouteStates.matches(after.state, "Ready")).toBe(
          true
        );
        expect(opened).toEqual(["Breakfast", "Morning"]);
      }).pipe(
        Effect.provide(
          _servicesLayer({
            changes: Stream.fromQueue(changes),
            day: Effect.gen(function* () {
              const { dailyLog, plan } = yield* _fixtures;
              const mealName = Array.isReadonlyArrayNonEmpty(opened)
                ? "Morning"
                : "Breakfast";
              opened.push(mealName);
              const renamed = new Domain.Plan({
                ...plan,
                meals: plan.meals.map(
                  (meal) => new Domain.PlanMeal({ ...meal, name: mealName })
                ),
              });

              return new DailyLogs.OpenedDay({
                dailyLog,
                plans: [renamed],
                selectedPlan: renamed,
              });
            }),
            replaced: [],
          })
        )
      );
    }).pipe(Effect.scoped);
  });

  it.live("rejects a meal that is not part of the day plan", () =>
    Effect.gen(function* () {
      const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
        dateKey: _dateKey,
        meal: Domain.MealId.make("dinner"),
      });
      const failed = yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          MacroDetailsRouteStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(Option.some("Could not find this meal."));
    }).pipe(
      Effect.provide(_servicesLayer({ day: _openedDay, replaced: [] })),
      Effect.scoped
    )
  );

  it.live("shows an unrecorded day as a meal with no entries", () =>
    Effect.gen(function* () {
      const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
        dateKey: _dateKey,
        meal: Domain.MealId.make("breakfast"),
      });
      const ready = yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Ready")
      );

      expect(
        Option.map(
          MacroDetailsRouteStates.get(ready.state, "Ready"),
          ({ data }) => data.mealEntries
        )
      ).toEqual(Option.some([]));
    }).pipe(
      Effect.provide(
        _servicesLayer({
          day: Effect.map(
            _fixtures,
            ({ plan }) =>
              new DailyLogs.UnrecordedDay({
                dateKey: _dateKey,
                plans: [plan],
                selectedPlan: plan,
              })
          ),
          replaced: [],
        })
      ),
      Effect.scoped
    )
  );

  it.live("redirects to plan creation when there are no meal plans", () => {
    const replaced: Href[] = [];

    return Effect.gen(function* () {
      const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
        dateKey: _dateKey,
        meal: Domain.MealId.make("breakfast"),
      });

      yield* Machine.waitFor(
        route,
        ({ state }) =>
          replaced.length === 1 &&
          MacroDetailsRouteStates.matches(state, "Redirected")
      );

      expect(replaced).toEqual([
        { pathname: "/plans/new", params: { dateKey: _dateKey } },
      ]);
    }).pipe(
      Effect.provide(
        _servicesLayer({
          day: Effect.fail(new DailyLogs.NoMealPlans({ dateKey: _dateKey })),
          replaced,
        })
      ),
      Effect.scoped
    );
  });

  it.live("shows a retryable failure when details cannot load", () =>
    Effect.gen(function* () {
      const route = yield* LocalMachine.start(MacroDetailsRouteMachine, {
        dateKey: _dateKey,
        meal: Domain.MealId.make("breakfast"),
      });
      const failed = yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          MacroDetailsRouteStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(Option.some("Could not load nutrition details."));

      yield* route.send(MacroDetailsRouteEvents.Reload());
      yield* Machine.waitFor(route, ({ state }) =>
        MacroDetailsRouteStates.matches(state, "Failed")
      );
    }).pipe(
      Effect.provide(
        _servicesLayer({
          day: Effect.fail(
            new Store.NutritionStoreError({ cause: "database unavailable" })
          ),
          replaced: [],
        })
      ),
      Effect.scoped
    )
  );
});

describe("MacroDetailsSelectionMachine", () => {
  it.effect("toggles the selected metric, estimates and more nutrients", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(MacroDetailsSelectionMachine, {
        events: [
          MacroDetailsSelectionEvents.SelectMetric({ metricName: "fatGrams" }),
          MacroDetailsSelectionEvents.SelectMetric({
            metricName: "foodCostEur",
          }),
          MacroDetailsSelectionEvents.SelectMetric({
            metricName: "foodCostEur",
          }),
          MacroDetailsSelectionEvents.ToggleEstimates(),
          MacroDetailsSelectionEvents.SelectMetric({
            metricName: "foodWeightGrams",
          }),
          MacroDetailsSelectionEvents.ClearSelection(),
          MacroDetailsSelectionEvents.ToggleMoreNutrients(),
          MacroDetailsSelectionEvents.SelectMetric({ metricName: "saltGrams" }),
          MacroDetailsSelectionEvents.ToggleMoreNutrients(),
        ],
      });

      yield* MachineTest.verify(MacroDetailsSelectionMachine, trace);
      expect(trace.initial.startingState.value).toMatchObject({
        includeEstimates: true,
        moreNutrients: false,
        selectedMetricName: null,
      });
      expect(trace.steps.map(({ after }) => after.value)).toMatchObject([
        { includeEstimates: true, selectedMetricName: "fatGrams" },
        { includeEstimates: true, selectedMetricName: "foodCostEur" },
        { includeEstimates: true, selectedMetricName: null },
        { includeEstimates: false, selectedMetricName: null },
        { includeEstimates: false, selectedMetricName: "foodWeightGrams" },
        { includeEstimates: false, selectedMetricName: null },
        { moreNutrients: true, selectedMetricName: null },
        { moreNutrients: true, selectedMetricName: "saltGrams" },
        { moreNutrients: false, selectedMetricName: "saltGrams" },
      ]);

      const coverage = MachineTest.coverage(
        MacroDetailsSelectionMachine,
        trace
      );
      expect(coverage.transitions.definitions.missing).toBe(0);
    })
  );
});
