import { MealComparisons } from "@mai/nutrition";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Match, Result, Schema, Stream } from "effect";

import { reloadOnDataChange } from "./services/data-changes.ts";
import { Navigation } from "./services/navigation.ts";

export const MacroDetailsRouteData = Schema.Struct({
  comparison: Schema.NullOr(MealComparisons.Baseline),
  dateKey: Domain.DateKey,
  foods: Schema.Array(Domain.Food),
  meal: Domain.MealId,
  mealEntries: Schema.Array(Domain.MealEntry),
  mealLabel: Schema.NonEmptyString,
  plan: Domain.Plan,
});

export type MacroDetailsRouteData = typeof MacroDetailsRouteData.Type;

const MacroDetailsRouteInput = Schema.Struct({
  dateKey: Domain.DateKey,
  meal: Domain.MealId,
});

export const MacroDetailsRouteStates = Machine.state({
  fields: MacroDetailsRouteInput.fields,
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: MacroDetailsRouteData } },
    Redirected: { fields: { dateKey: Domain.DateKey } },
  },
});

export const MacroDetailsRouteEvents = Machine.events({ Reload: {} });

const _loadMealDetails = (input: typeof MacroDetailsRouteInput.Type) =>
  Effect.gen(function* () {
    const views = yield* NutritionViews.NutritionViews;
    const view = yield* views.day({ input: { dateKey: input.dateKey } });
    const planMeal = view.day.selectedPlan.meals.find(
      (candidate) => candidate.id === input.meal
    );

    if (planMeal === undefined) {
      return { _tag: "InvalidRoute" as const };
    }

    return {
      _tag: "Ready" as const,
      data: {
        comparison:
          MealComparisons.buildBaselines({
            dateKey: input.dateKey,
            planId: view.day.selectedPlan.id,
            report: view.comparisonReport,
          }).find((baseline) => baseline.mealId === input.meal) ?? null,
        dateKey: input.dateKey,
        foods: view.foods,
        meal: input.meal,
        mealEntries: view.mealEntries.filter(
          (mealEntry) => mealEntry.mealId === input.meal
        ),
        mealLabel: planMeal.name,
        plan: view.day.selectedPlan,
      },
    };
  }).pipe(
    Effect.catchTag("NoMealPlans", ({ dateKey }) =>
      Effect.succeed({ _tag: "NoMealPlans" as const, dateKey })
    )
  );

export const MacroDetailsRouteMachine = Machine.make({
  id: "MacroDetailsRoute",
  root: MacroDetailsRouteStates,
  events: MacroDetailsRouteEvents,
  input: MacroDetailsRouteInput,
  effects: {
    loadMacroDetails: _loadMealDetails,
    redirectToNewPlan: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;

        yield* navigation.replace({
          pathname: "/plans/new",
          params: { dateKey },
        });
      }),
  },
  streams: {
    reloadMacroDetails: (input: typeof MacroDetailsRouteInput.Type) =>
      reloadOnDataChange(_loadMealDetails(input)).pipe(
        Stream.filterMap((loaded) =>
          loaded._tag === "Ready"
            ? Result.succeed(loaded.data)
            : Result.failVoid
        )
      ),
  },
}).handle({
  root: ({ input }) => ({ dateKey: input.dateKey, meal: input.meal }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadMacroDetails",
        input: ({ root }) => ({ dateKey: root.dateKey, meal: root.meal }),
        onDone: {
          branches: [
            { target: "Failed" },
            { target: "Redirected" },
            { target: "Ready" },
          ],
          resolve: ({ output, select }) =>
            Match.value(output).pipe(
              Match.tagsExhaustive({
                InvalidRoute: () =>
                  select.target("Failed", {
                    data: { message: "Could not find this meal." },
                  }),
                NoMealPlans: ({ dateKey }) =>
                  select.target("Redirected", { data: { dateKey } }),
                Ready: ({ data }) => select.target("Ready", { data: { data } }),
              })
            ),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({
            message: remoteFailureMessage({
              error,
              fallback: "Could not load nutrition details.",
            }),
          }),
        },
      },
    },
    Failed: {
      on: { Reload: { target: "Loading" } },
    },
    Ready: {
      on: { Reload: { target: "Loading" } },
      invoke: {
        src: "reloadMacroDetails",
        input: ({ root }) => ({ dateKey: root.dateKey, meal: root.meal }),
        onElement: {
          update: {
            Ready: ({ element, state }) => ({ ...state, data: element }),
          },
        },
        onDone: { stay: true },
      },
    },
    Redirected: {
      invoke: {
        src: "redirectToNewPlan",
        input: ({ state }) => state.dateKey,
        onDone: { stay: true },
      },
    },
  },
});

const FoodWeightMetricName = "foodWeightGrams";
const FoodCostMetricName = "foodCostEur";

export const MacroDetailMetricName = Schema.Literals([
  ...Reporting.NutrientNames,
  FoodWeightMetricName,
  FoodCostMetricName,
]);

export const MacroDetailsSelectionStates = Machine.state({
  fields: {
    includeEstimates: Schema.Boolean,
    moreNutrients: Schema.Boolean,
    selectedMetricName: Schema.NullOr(MacroDetailMetricName),
  },
});

export const MacroDetailsSelectionEvents = Machine.events({
  ClearSelection: {},
  SelectMetric: { metricName: MacroDetailMetricName },
  ToggleEstimates: {},
  ToggleMoreNutrients: {},
});

export const MacroDetailsSelectionMachine = Machine.make({
  id: "MacroDetailsSelection",
  root: MacroDetailsSelectionStates,
  events: MacroDetailsSelectionEvents,
}).handle({
  root: {
    includeEstimates: true,
    moreNutrients: false,
    selectedMetricName: null,
  },
  on: {
    ClearSelection: {
      update: { root: ({ root }) => ({ ...root, selectedMetricName: null }) },
    },
    SelectMetric: {
      update: {
        root: ({ root, event }) => ({
          ...root,
          selectedMetricName:
            root.selectedMetricName === event.metricName
              ? null
              : event.metricName,
        }),
      },
    },
    ToggleEstimates: {
      update: {
        root: ({ root }) => ({
          ...root,
          includeEstimates: !root.includeEstimates,
        }),
      },
    },
    ToggleMoreNutrients: {
      update: {
        root: ({ root }) => ({
          ...root,
          moreNutrients: !root.moreNutrients,
        }),
      },
    },
  },
});
