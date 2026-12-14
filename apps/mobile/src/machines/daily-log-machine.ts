import { MealComparisons } from "@mai/nutrition";
import * as Domain from "@mai/nutrition/domain";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Match,
  Option,
  Schema,
} from "effect";

import { loadDayWeight } from "./daily-body-weight-machine.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";
import { Navigation } from "./services/navigation.ts";

export const DailyLogViewData = Schema.Struct({
  comparisons: Schema.Array(MealComparisons.Baseline),
  dailyLog: Schema.NullOr(Domain.DailyLog),
  dateKey: Domain.DateKey,
  foods: Schema.Array(Domain.Food),
  mealEntries: Schema.Array(Domain.MealEntry),
  plan: Domain.Plan,
});

export type DailyLogViewData = typeof DailyLogViewData.Type;

const DayNotice = Schema.NullOr(Schema.String);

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
        UpdatingMode: { fields: { mode: Domain.DailyLogMode } },
        SavingWater: {
          fields: {
            sending: Schema.NullOr(Domain.WaterServingCount),
            waterServings: Schema.NullOr(Domain.WaterServingCount),
          },
        },
      },
    },
  },
});

export const DailyLogRouteEvents = Machine.events({
  DeleteDay: {},
  Reload: {},
  SetDayMode: { mode: Domain.DailyLogMode },
  SetWaterServings: {
    waterServings: Schema.NullOr(Domain.WaterServingCount),
  },
});

const _newerDailyLog = ({
  current,
  next,
}: {
  readonly current: Domain.DailyLog | null;
  readonly next: Domain.DailyLog | null;
}) =>
  current !== null &&
  next !== null &&
  DateTime.isLessThan(next.updatedAt, current.updatedAt)
    ? current
    : next;

export const shownWaterServings = (
  snapshot: Machine.Snapshot<typeof DailyLogRouteStates>
) =>
  Option.match(DailyLogRouteStates.get(snapshot, "Ready.SavingWater"), {
    onNone: () =>
      Option.match(DailyLogRouteStates.get(snapshot, "Ready"), {
        onNone: () => null,
        onSome: ({ data }) => data.dailyLog?.waterServings ?? null,
      }),
    onSome: ({ waterServings }) => waterServings,
  });

const _loadDay = ({ dateKey }: { readonly dateKey: Domain.DateKey }) =>
  Effect.gen(function* () {
    const views = yield* NutritionViews.NutritionViews;
    const [view] = yield* Effect.all(
      [views.day({ input: { dateKey } }), Effect.exit(loadDayWeight(dateKey))],
      { concurrency: "unbounded" }
    );

    return {
      comparisons: MealComparisons.buildBaselines({
        report: view.comparisonReport,
        dateKey,
        planId: view.day.selectedPlan.id,
      }),
      dailyLog: view.day._tag === "OpenedDay" ? view.day.dailyLog : null,
      dateKey,
      foods: view.foods,
      mealEntries: view.mealEntries,
      plan: view.day.selectedPlan,
    };
  }).pipe(
    Effect.timed,
    Effect.tap(([duration]) =>
      Effect.log(`Day ${dateKey} loaded in ${Duration.toMillis(duration)} ms`)
    ),
    Effect.map(([, data]) => data)
  );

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
  streams: {
    reloadDay: (dateKey: Domain.DateKey) =>
      reloadOnDataChange(_loadDay({ dateKey })),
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
          data: ({ error }) => ({
            message: remoteFailureMessage({ error, fallback: error.message }),
          }),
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
      invoke: {
        src: "reloadDay",
        input: ({ root }) => root.dateKey,
        onElement: {
          update: {
            Ready: ({ element, state }) => ({
              ...state,
              data: {
                ...element,
                dailyLog: _newerDailyLog({
                  current: state.data.dailyLog,
                  next: element.dailyLog,
                }),
              },
            }),
          },
        },
        onDone: { stay: true },
      },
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
              target: "Ready.SavingWater",
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  message: null,
                }),
              },
              data: ({ event }) => ({
                sending: event.waterServings,
                waterServings: event.waterServings,
              }),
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
                Ready: ({ ancestors, error }) => ({
                  ...ancestors.Ready,
                  message: remoteFailureMessage({
                    error,
                    fallback: "Could not delete this day. Please try again.",
                  }),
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
                Ready: ({ ancestors, error }) => ({
                  ...ancestors.Ready,
                  message: remoteFailureMessage({
                    error,
                    fallback:
                      "Could not change this day mode. Please try again.",
                  }),
                }),
              },
            },
          },
        },
        SavingWater: {
          on: {
            SetWaterServings: {
              update: {
                "Ready.SavingWater": ({ event, state }) => ({
                  ...state,
                  waterServings: event.waterServings,
                }),
              },
            },
          },
          invoke: {
            src: "setWaterServings",
            input: ({ ancestors, state }) => ({
              dateKey: ancestors.Ready.data.dateKey,
              waterServings: state.sending,
            }),
            onDone: {
              reenter: true,
              branches: [
                { target: "Ready.Idle", update: "Ready" },
                { target: "Ready.SavingWater", update: "Ready" },
              ],
              resolve: ({ ancestors, output, select, state }) => {
                const ready = {
                  data: {
                    ...ancestors.Ready.data,
                    dailyLog: _newerDailyLog({
                      current: ancestors.Ready.data.dailyLog,
                      next: output,
                    }),
                  },
                  message: null,
                };

                return state.waterServings === state.sending
                  ? select.target("Ready.Idle", { update: { Ready: ready } })
                  : select.target("Ready.SavingWater", {
                      data: {
                        sending: state.waterServings,
                        waterServings: state.waterServings,
                      },
                      update: { Ready: ready },
                    });
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, error }) => ({
                  ...ancestors.Ready,
                  message: remoteFailureMessage({
                    error,
                    fallback: "Could not update daily water. Please try again.",
                  }),
                }),
              },
            },
          },
        },
      },
    },
  },
});
