import { MealComparisons, MealRepeats } from "@mai/nutrition";
import * as Domain from "@mai/nutrition/domain";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as Foods from "@mai/nutrition/services/foods";
import * as MealEntries from "@mai/nutrition/services/meal-entries";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import { Machine } from "@typeonce/effect-machine";
import { Array, Effect, Match, Schema } from "effect";

import { shiftDateKey } from "../lib/date-keys.ts";
import { Navigation } from "./services/navigation.ts";

export const DailyLogViewData = Schema.Struct({
  comparisons: Schema.Array(MealComparisons.Baseline),
  dailyLog: Schema.NullOr(Domain.DailyLog),
  dateKey: Domain.DateKey,
  foods: Schema.Array(Domain.Food),
  mealEntries: Schema.Array(Domain.MealEntry),
  plan: Domain.Plan,
  repeats: Schema.Array(MealRepeats.MealRepeatSuggestion),
});

export type DailyLogViewData = typeof DailyLogViewData.Type;

const DayNotice = Schema.NullOr(Schema.String);

export function previousMealFor({
  data,
  mealId,
}: {
  readonly data: DailyLogViewData;
  readonly mealId: Domain.MealId;
}) {
  return (
    data.repeats.find((suggestion) => suggestion.mealId === mealId)?.previous ??
    null
  );
}

export const DailyLogRouteStates = Machine.state({
  fields: { dateKey: Domain.DateKey },
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Redirected: { fields: { dateKey: Domain.DateKey } },
    Ready: {
      fields: { data: DailyLogViewData, message: DayNotice },
      states: {
        Idle: {},
        Deleting: {},
        Repeating: {
          fields: {
            mealEntryIds: Schema.Array(Domain.MealEntryId),
            mealId: Domain.MealId,
          },
        },
        UpdatingMode: { fields: { mode: Domain.DailyLogMode } },
        UpdatingWater: {
          fields: { waterServings: Schema.NullOr(Domain.WaterServingCount) },
        },
      },
    },
  },
});

export const DailyLogRouteEvents = Machine.events({
  DeleteDay: {},
  Reload: {},
  RepeatMeal: { mealId: Domain.MealId },
  SetDayMode: { mode: Domain.DailyLogMode },
  SetWaterServings: {
    waterServings: Schema.NullOr(Domain.WaterServingCount),
  },
});

const _loadDay = ({ dateKey }: { readonly dateKey: Domain.DateKey }) =>
  Effect.gen(function* () {
    const dailyLogs = yield* DailyLogs.DailyLogs;
    const foodsService = yield* Foods.Foods;
    const mealEntriesService = yield* MealEntries.MealEntries;
    const reports = yield* NutritionReports.NutritionReports;
    const day = yield* dailyLogs.open({ input: { dateKey } });
    const mealEntries =
      day._tag === "OpenedDay"
        ? yield* mealEntriesService.listForDay({ input: { dateKey } })
        : [];
    const repeats = yield* mealEntriesService.listRepeatSuggestions({
      input: { dateKey, planId: day.selectedPlan.id },
    });
    const foods = yield* foodsService.getMany({
      input: {
        foodIds: Array.dedupe(
          Domain.mealEntryFoodIds([
            ...mealEntries,
            ...repeats.flatMap((suggestion) => [
              ...(suggestion.previous?.entries ?? []),
              ...(suggestion.usual?.entries ?? []),
            ]),
          ])
        ),
      },
    });
    const report = yield* reports.getRange({
      input: {
        startDateKey: shiftDateKey({
          dateKey,
          days: -MealComparisons.LOOKBACK_DAYS,
        }),
        endDateKey: shiftDateKey({ dateKey, days: -1 }),
      },
    });

    return {
      comparisons: MealComparisons.buildBaselines({
        report,
        dateKey,
        planId: day.selectedPlan.id,
      }),
      dailyLog: day._tag === "OpenedDay" ? day.dailyLog : null,
      dateKey,
      foods,
      mealEntries,
      plan: day.selectedPlan,
      repeats,
    };
  });

export const DailyLogRouteMachine = Machine.make({
  id: "DailyLogRoute",
  root: DailyLogRouteStates,
  events: DailyLogRouteEvents,
  input: Schema.Struct({ dateKey: Domain.DateKey }),
  effects: {
    loadDailyLog: (dateKey: Domain.DateKey) =>
      _loadDay({ dateKey }).pipe(
        Effect.map((data) => ({ _tag: "Ready" as const, data })),
        Effect.catchTag("NoMealPlans", ({ dateKey: noPlanDateKey }) =>
          Effect.succeed({
            _tag: "NoMealPlans" as const,
            dateKey: noPlanDateKey,
          })
        )
      ),
    repeatMeal: (input: MealEntries.CopyMealEntriesInput) =>
      Effect.gen(function* () {
        const mealEntries = yield* MealEntries.MealEntries;
        const dateKey = yield* Schema.decodeEffect(Domain.DateKey)(
          input.dateKey
        );

        yield* mealEntries.copyToMeal({ input });

        return yield* _loadDay({ dateKey });
      }),
    deleteDailyLog: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const dailyLogs = yield* DailyLogs.DailyLogs;

        yield* dailyLogs.remove({ input: { dateKey } });
      }),
    setDailyLogMode: (input: {
      readonly dateKey: Domain.DateKey;
      readonly mode: Domain.DailyLogMode;
    }) =>
      Effect.gen(function* () {
        const dailyLogs = yield* DailyLogs.DailyLogs;
        const changedDay = yield* dailyLogs.setMode({ input });

        return changedDay.dailyLog;
      }),
    setWaterServings: (input: {
      readonly dateKey: Domain.DateKey;
      readonly waterServings: Domain.WaterServingCount | null;
    }) =>
      Effect.gen(function* () {
        const dailyLogs = yield* DailyLogs.DailyLogs;
        const changedDay = yield* dailyLogs.setWaterServings({ input });

        return changedDay.dailyLog;
      }),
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
  root: ({ input }) => ({ dateKey: input.dateKey }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadDailyLog",
        input: ({ root }) => root.dateKey,
        onDone: {
          branches: [{ target: "Redirected" }, { target: "Ready" }],
          resolve: ({ output, select }) =>
            Match.value(output).pipe(
              Match.tagsExhaustive({
                NoMealPlans: ({ dateKey }) =>
                  select.target("Redirected", { data: { dateKey } }),
                Ready: ({ data }) =>
                  select.target("Ready", { data: { data, message: null } }),
              })
            ),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({ message: error.message }),
        },
      },
    },
    Failed: {
      on: { Reload: { target: "Loading" } },
    },
    Redirected: {
      invoke: {
        src: "redirectToNewPlan",
        input: ({ state }) => state.dateKey,
        onDone: { stay: true },
      },
    },
    Ready: {
      initial: { target: "Ready.Idle" },
      states: {
        Idle: {
          on: {
            DeleteDay: {
              guard: ({ ancestors }) =>
                ancestors.Ready.data.dailyLog !== null &&
                ancestors.Ready.data.dailyLog.waterServings === null &&
                !Array.isReadonlyArrayNonEmpty(
                  ancestors.Ready.data.mealEntries
                ),
              target: "Ready.Deleting",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: null,
                }),
              },
            },
            Reload: { target: "Loading" },
            RepeatMeal: {
              guard: ({ ancestors, event }) =>
                previousMealFor({
                  data: ancestors.Ready.data,
                  mealId: event.mealId,
                }) !== null &&
                !ancestors.Ready.data.mealEntries.some(
                  (entry) => entry.mealId === event.mealId
                ),
              target: "Ready.Repeating",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: null,
                }),
              },
              data: ({ ancestors, event }) => ({
                mealEntryIds:
                  previousMealFor({
                    data: ancestors.Ready.data,
                    mealId: event.mealId,
                  })?.entries.map((entry) => entry.id) ?? [],
                mealId: event.mealId,
              }),
            },
            SetDayMode: {
              target: "Ready.UpdatingMode",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: null,
                }),
              },
              data: ({ event }) => ({ mode: event.mode }),
            },
            SetWaterServings: {
              target: "Ready.UpdatingWater",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: null,
                }),
              },
              data: ({ event }) => ({ waterServings: event.waterServings }),
            },
          },
        },
        Deleting: {
          invoke: {
            src: "deleteDailyLog",
            input: ({ ancestors }) => ancestors.Ready.data.dateKey,
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors }) => ({
                  data: { ...ancestors.Ready.data, dailyLog: null },
                  message: null,
                }),
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: "Could not delete this day. Please try again.",
                }),
              },
            },
          },
        },
        Repeating: {
          invoke: {
            src: "repeatMeal",
            input: ({ ancestors, state }) => ({
              dateKey: ancestors.Ready.data.dateKey,
              mealEntryIds: state.mealEntryIds,
              mealId: state.mealId,
            }),
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ output }) => ({ data: output, message: null }),
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: "Could not repeat this meal. Please try again.",
                }),
              },
            },
          },
        },
        UpdatingMode: {
          invoke: {
            src: "setDailyLogMode",
            input: ({ ancestors, state }) => ({
              dateKey: ancestors.Ready.data.dateKey,
              mode: state.mode,
            }),
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, output }) => ({
                  data: { ...ancestors.Ready.data, dailyLog: output },
                  message: null,
                }),
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: "Could not change this day mode. Please try again.",
                }),
              },
            },
          },
        },
        UpdatingWater: {
          invoke: {
            src: "setWaterServings",
            input: ({ ancestors, state }) => ({
              dateKey: ancestors.Ready.data.dateKey,
              waterServings: state.waterServings,
            }),
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, output }) => ({
                  data: { ...ancestors.Ready.data, dailyLog: output },
                  message: null,
                }),
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: "Could not update daily water. Please try again.",
                }),
              },
            },
          },
        },
      },
    },
  },
});
