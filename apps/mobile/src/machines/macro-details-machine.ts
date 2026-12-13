import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as Foods from "@mai/nutrition/services/foods";
import * as MealEntries from "@mai/nutrition/services/meal-entries";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Match, Schema, Stream } from "effect";

import { reloadOnDataChange } from "./services/data-changes.ts";
import { Navigation } from "./services/navigation.ts";

const OpenedDay = Schema.TaggedStruct("OpenedDay", {
  dailyLog: Domain.DailyLog,
  plans: Schema.Array(Domain.Plan),
  selectedPlan: Domain.Plan,
});

const MacroDetailsScope = Schema.Union([
  Schema.TaggedStruct("Day", {}),
  Schema.TaggedStruct("Meal", {
    meal: Domain.MealId,
  }),
]);

export const MacroDetailsRouteData = Schema.Struct({
  dateKey: Domain.DateKey,
  day: OpenedDay,
  foods: Schema.Array(Domain.Food),
  mealEntries: Schema.Array(Domain.MealEntry),
  scope: MacroDetailsScope,
});

export type MacroDetailsRouteData = typeof MacroDetailsRouteData.Type;

const MacroDetailsRouteInput = Schema.Struct({
  dateKey: Domain.DateKey,
  meal: Schema.UndefinedOr(Domain.MealId),
});

export const MacroDetailsRouteStates = Machine.state({
  fields: {
    dateKey: Domain.DateKey,
    meal: Schema.UndefinedOr(Domain.MealId),
  },
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: MacroDetailsRouteData } },
    Redirected: { fields: { dateKey: Domain.DateKey } },
  },
});

export const MacroDetailsRouteEvents = Machine.events({ Reload: {} });

const _loadMacroDetails = (input: typeof MacroDetailsRouteInput.Type) =>
  Effect.gen(function* () {
    const dailyLogs = yield* DailyLogs.DailyLogs;
    const foodsService = yield* Foods.Foods;
    const mealEntriesService = yield* MealEntries.MealEntries;
    const day = yield* dailyLogs.open({
      input: { dateKey: input.dateKey },
    });

    if (day._tag === "UnrecordedDay") {
      return {
        _tag: "UnrecordedDay" as const,
        dateKey: day.dateKey,
      };
    }

    const selectedMeal =
      input.meal === undefined
        ? undefined
        : day.selectedPlan.meals.find((planMeal) => planMeal.id === input.meal);

    if (input.meal !== undefined && selectedMeal === undefined) {
      return {
        _tag: "InvalidRoute" as const,
      };
    }

    const dayMealEntries = yield* mealEntriesService.listForDay({
      input: {
        dateKey: day.dailyLog.dateKey,
      },
    });
    const mealEntries =
      input.meal === undefined
        ? dayMealEntries
        : dayMealEntries.filter((mealEntry) => mealEntry.mealId === input.meal);
    const foods = yield* foodsService.getMany({
      input: {
        foodIds: Domain.mealEntryFoodIds(mealEntries),
      },
    });

    return {
      _tag: "Ready" as const,
      data: {
        dateKey: day.dailyLog.dateKey,
        day,
        foods,
        mealEntries,
        scope:
          input.meal === undefined
            ? {
                _tag: "Day" as const,
              }
            : {
                _tag: "Meal" as const,
                meal: input.meal,
              },
      },
    };
  }).pipe(
    Effect.catchTag("NoMealPlans", ({ dateKey }) =>
      Effect.succeed({
        _tag: "NoMealPlans" as const,
        dateKey,
      })
    )
  );

export const MacroDetailsRouteMachine = Machine.make({
  id: "MacroDetailsRoute",
  root: MacroDetailsRouteStates,
  events: MacroDetailsRouteEvents,
  input: MacroDetailsRouteInput,
  streams: {
    reloadMacroDetails: (input: typeof MacroDetailsRouteInput.Type) =>
      reloadOnDataChange(_loadMacroDetails(input)).pipe(
        Stream.filter((output) => output._tag === "Ready"),
        Stream.map((output) => output.data)
      ),
  },
  effects: {
    loadMacroDetails: _loadMacroDetails,
    redirectToNewPlan: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;

        yield* navigation.replace({
          pathname: "/plans/new",
          params: { dateKey },
        });
      }),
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
                UnrecordedDay: () =>
                  select.target("Failed", {
                    data: {
                      message:
                        "Log food or water on this day to see its details.",
                    },
                  }),
              })
            ),
        },
        onFailure: {
          target: "Failed",
          data: { message: "Could not load nutrition details." },
        },
      },
    },
    Failed: {
      on: { Reload: { target: "Loading" } },
    },
    Ready: {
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
      on: { Reload: { target: "Loading" } },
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
    selectedMetricName: Schema.NullOr(MacroDetailMetricName),
  },
});

export const MacroDetailsSelectionEvents = Machine.events({
  ClearSelection: {},
  SelectMetric: { metricName: MacroDetailMetricName },
  ToggleEstimates: {},
});

export const MacroDetailsSelectionMachine = Machine.make({
  id: "MacroDetailsSelection",
  root: MacroDetailsSelectionStates,
  events: MacroDetailsSelectionEvents,
}).handle({
  root: { includeEstimates: true, selectedMetricName: null },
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
  },
});
