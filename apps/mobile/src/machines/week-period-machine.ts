import * as DateKeyArithmetic from "@mai/nutrition/date-key-arithmetic";
import * as Domain from "@mai/nutrition/domain";
import * as PeriodSummary from "@mai/nutrition/period-summary";
import * as BodyWeightReports from "@mai/nutrition/services/body-weight-reports";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import { Machine } from "@typeonce/effect-machine";
import { DateTime, Effect, Match, Schema } from "effect";

import { dateKeyFromDate } from "../lib/date-keys.ts";

const WeekOffset = Schema.Int;

export const WeekPeriodInput = Schema.Struct({
  anchorDateKey: Domain.DateKey,
});

export type WeekPeriodInput = typeof WeekPeriodInput.Type;

const _loadWeek = ({
  anchorDateKey,
  weekOffset,
}: {
  readonly anchorDateKey: Domain.DateKey;
  readonly weekOffset: number;
}) =>
  Effect.gen(function* () {
    const todayDateKey = yield* Schema.decodeEffect(Domain.DateKey)(
      dateKeyFromDate({ date: yield* DateTime.nowAsDate })
    );
    const dateKey = yield* DateKeyArithmetic.shiftDateKey({
      dateKey: anchorDateKey,
      days: weekOffset * 7,
    });
    const week = yield* PeriodSummary.weekPeriodRange({ dateKey });
    const weightRange = yield* PeriodSummary.weightReportRangeForPeriod(week);
    const nutritionReports = yield* NutritionReports.NutritionReports;
    const bodyWeightReports = yield* BodyWeightReports.BodyWeightReports;
    const nutrition = yield* nutritionReports.getRange({ input: week });
    const weight = yield* bodyWeightReports.getRange({ input: weightRange });

    return yield* PeriodSummary.summarizeNutritionPeriod({
      nutrition,
      todayDateKey,
      weight,
    });
  }).pipe(
    Effect.map((summary) => ({ _tag: "Loaded" as const, summary })),
    Effect.catchTag("NoNutritionReportPlans", () =>
      Effect.succeed({ _tag: "NoPlans" as const })
    ),
    Effect.catch(() =>
      Effect.succeed({
        _tag: "Failed" as const,
        message: "Something went wrong while loading this week.",
      })
    )
  );

export const WeekPeriodStates = Machine.state({
  fields: { anchorDateKey: Domain.DateKey },
  states: {
    Week: {
      fields: { weekOffset: WeekOffset },
      states: {
        Loading: {},
        Failed: { fields: { message: Schema.String } },
        NoPlans: {},
        Ready: {
          fields: {
            notice: Schema.NullOr(Schema.String),
            summary: PeriodSummary.PeriodSummary,
          },
          states: {
            Idle: {},
            Refreshing: {},
            MarkingFasting: { fields: { dateKey: Domain.DateKey } },
          },
        },
      },
    },
  },
});

export const WeekPeriodEvents = Machine.events({
  MarkFasting: { dateKey: Domain.DateKey },
  NextWeek: {},
  PreviousWeek: {},
  Refresh: {},
});

export const WeekPeriodMachine = Machine.make({
  id: "WeekPeriod",
  root: WeekPeriodStates,
  events: WeekPeriodEvents,
  input: WeekPeriodInput,
  effects: {
    loadWeek: _loadWeek,
    markFasting: ({
      dateKey,
      root,
    }: {
      readonly dateKey: Domain.DateKey;
      readonly root: {
        readonly anchorDateKey: Domain.DateKey;
        readonly weekOffset: number;
      };
    }) =>
      Effect.gen(function* () {
        const dailyLogs = yield* DailyLogs.DailyLogs;

        yield* dailyLogs.setMode({ input: { dateKey, mode: "fasting" } });

        return yield* _loadWeek(root);
      }).pipe(
        Effect.catch(() =>
          Effect.succeed({
            _tag: "MarkFailed" as const,
            message: "Could not mark that day as fasting.",
          })
        )
      ),
  },
}).handle({
  root: ({ input }) => ({ anchorDateKey: input.anchorDateKey }),
  initial: { target: "Week", data: { weekOffset: 0 } },
  states: {
    Week: {
      initial: { target: "Week.Loading" },
      on: {
        NextWeek: {
          target: "Week",
          reenter: true,
          data: ({ state }) => ({ weekOffset: state.weekOffset + 1 }),
        },
        PreviousWeek: {
          target: "Week",
          reenter: true,
          data: ({ state }) => ({ weekOffset: state.weekOffset - 1 }),
        },
      },
      states: {
        Loading: {
          invoke: {
            src: "loadWeek",
            input: ({ ancestors, root }) => ({
              anchorDateKey: root.anchorDateKey,
              weekOffset: ancestors.Week.weekOffset,
            }),
            onDone: {
              branches: [
                { target: "Week.Failed" },
                { target: "Week.NoPlans" },
                { target: "Week.Ready" },
              ],
              resolve: ({ output, select }) =>
                Match.value(output).pipe(
                  Match.tagsExhaustive({
                    Failed: ({ message }) =>
                      select.target("Week.Failed", { data: { message } }),
                    Loaded: ({ summary }) =>
                      select.target("Week.Ready", {
                        data: { notice: null, summary },
                      }),
                    NoPlans: () => select.target("Week.NoPlans"),
                  })
                ),
            },
          },
        },
        Failed: { on: { Refresh: { target: "Week.Loading" } } },
        NoPlans: { on: { Refresh: { target: "Week.Loading" } } },
        Ready: {
          initial: { target: "Week.Ready.Idle" },
          states: {
            Idle: {
              on: {
                MarkFasting: {
                  target: "Week.Ready.MarkingFasting",
                  data: ({ event }) => ({ dateKey: event.dateKey }),
                },
                Refresh: { target: "Week.Ready.Refreshing" },
              },
            },
            Refreshing: {
              invoke: {
                src: "loadWeek",
                input: ({ ancestors, root }) => ({
                  anchorDateKey: root.anchorDateKey,
                  weekOffset: ancestors.Week.weekOffset,
                }),
                onDone: {
                  branches: [
                    { target: "Week.Failed" },
                    { target: "Week.NoPlans" },
                    { target: "Week.Ready.Idle", update: "Week.Ready" },
                  ],
                  resolve: ({ output, select }) =>
                    Match.value(output).pipe(
                      Match.tagsExhaustive({
                        Failed: ({ message }) =>
                          select.target("Week.Failed", { data: { message } }),
                        Loaded: ({ summary }) =>
                          select.target("Week.Ready.Idle", {
                            update: {
                              "Week.Ready": { notice: null, summary },
                            },
                          }),
                        NoPlans: () => select.target("Week.NoPlans"),
                      })
                    ),
                },
              },
            },
            MarkingFasting: {
              invoke: {
                src: "markFasting",
                input: ({ ancestors, root, state }) => ({
                  dateKey: state.dateKey,
                  root: {
                    anchorDateKey: root.anchorDateKey,
                    weekOffset: ancestors.Week.weekOffset,
                  },
                }),
                onDone: {
                  branches: [
                    { target: "Week.Failed" },
                    { target: "Week.NoPlans" },
                    { target: "Week.Ready.Idle", update: "Week.Ready" },
                  ],
                  resolve: ({ ancestors, output, select }) =>
                    Match.value(output).pipe(
                      Match.tagsExhaustive({
                        Failed: ({ message }) =>
                          select.target("Week.Failed", { data: { message } }),
                        Loaded: ({ summary }) =>
                          select.target("Week.Ready.Idle", {
                            update: {
                              "Week.Ready": { notice: null, summary },
                            },
                          }),
                        MarkFailed: ({ message }) =>
                          select.target("Week.Ready.Idle", {
                            update: {
                              "Week.Ready": {
                                notice: message,
                                summary: ancestors["Week.Ready"].summary,
                              },
                            },
                          }),
                        NoPlans: () => select.target("Week.NoPlans"),
                      })
                    ),
                },
              },
            },
          },
        },
      },
    },
  },
});
