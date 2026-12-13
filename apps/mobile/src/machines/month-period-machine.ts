import * as DateKeyArithmetic from "@mai/nutrition/date-key-arithmetic";
import * as Domain from "@mai/nutrition/domain";
import * as PeriodSummary from "@mai/nutrition/period-summary";
import * as BodyWeightReports from "@mai/nutrition/services/body-weight-reports";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import { Machine } from "@typeonce/effect-machine";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { DateTime, Effect, Match, Schema, Stream } from "effect";

import { dateKeyFromDate } from "../lib/date-keys.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";

export const MonthRangeDayCount = Schema.Literals([30, 90, 365]);

export type MonthRangeDayCount = typeof MonthRangeDayCount.Type;

export const IntakeAverageWindowDays = 7;

export const MonthPeriodView = Schema.Struct({
  intakeAverages: Schema.Array(PeriodSummary.TrailingAveragePoint).annotate({
    description:
      "Trailing 7-day average of calories over counted days, one point per day of the range. The first points reach back before the range.",
  }),
  summary: PeriodSummary.PeriodSummary,
});

export type MonthPeriodView = typeof MonthPeriodView.Type;

export const latestIntakeAverage = ({
  intakeAverages,
}: {
  readonly intakeAverages: readonly PeriodSummary.TrailingAveragePoint[];
}) =>
  intakeAverages
    .flatMap((point) =>
      point.average === null
        ? []
        : [{ average: point.average, dateKey: point.dateKey }]
    )
    .at(-1) ?? null;

export const MonthPeriodInput = Schema.Struct({
  rangeDayCount: MonthRangeDayCount,
});

export const MonthPeriodStates = Machine.state({
  states: {
    Range: {
      fields: { rangeDayCount: MonthRangeDayCount },
      states: {
        Loading: {},
        Failed: { fields: { message: Schema.String } },
        NoPlans: {},
        Ready: {
          fields: { view: MonthPeriodView },
          states: { Idle: {}, Refreshing: {} },
        },
      },
    },
  },
});

export const MonthPeriodEvents = Machine.events({
  Refresh: {},
  SelectRange: { rangeDayCount: MonthRangeDayCount },
});

const _loadRange = ({
  rangeDayCount,
}: {
  readonly rangeDayCount: MonthRangeDayCount;
}) =>
  Effect.gen(function* () {
    const todayDateKey = yield* Schema.decodeEffect(Domain.DateKey)(
      dateKeyFromDate({ date: yield* DateTime.nowAsDate })
    );
    const range = yield* PeriodSummary.trailingPeriodRange({
      dayCount: rangeDayCount,
      endDateKey: todayDateKey,
    });
    const averagesRange = {
      endDateKey: range.endDateKey,
      startDateKey: yield* DateKeyArithmetic.shiftDateKey({
        dateKey: range.startDateKey,
        days: 1 - IntakeAverageWindowDays,
      }),
    };
    const weightRange = yield* PeriodSummary.weightReportRangeForPeriod(range);
    const nutritionReports = yield* NutritionReports.NutritionReports;
    const bodyWeightReports = yield* BodyWeightReports.BodyWeightReports;
    const { nutrition, weight } = yield* Effect.all(
      {
        nutrition: nutritionReports.getRange({ input: averagesRange }),
        weight: bodyWeightReports.getRange({ input: weightRange }),
      },
      { concurrency: "unbounded" }
    );
    const averagesSummary = yield* PeriodSummary.summarizeNutritionPeriod({
      nutrition,
      todayDateKey,
      weight,
    });
    const summary = yield* PeriodSummary.summarizeNutritionPeriod({
      nutrition: {
        ...nutrition,
        days: nutrition.days.filter((day) => day.dateKey >= range.startDateKey),
        startDateKey: range.startDateKey,
      },
      todayDateKey,
      weight,
    });

    return {
      intakeAverages: PeriodSummary.trailingNutrientAverages({
        nutrientName: "energyKcal",
        summary: averagesSummary,
        windowDays: IntakeAverageWindowDays,
      }).filter((point) => point.dateKey >= range.startDateKey),
      summary,
    };
  }).pipe(
    Effect.map((view) => ({ _tag: "Loaded" as const, view })),
    Effect.catchTag("NoNutritionReportPlans", () =>
      Effect.succeed({ _tag: "NoPlans" as const })
    ),
    Effect.catch((error) =>
      Effect.succeed({
        _tag: "Failed" as const,
        message: remoteFailureMessage({
          error,
          fallback: "Something went wrong while loading this range.",
        }),
      })
    )
  );

export const MonthPeriodMachine = Machine.make({
  id: "MonthPeriod",
  root: MonthPeriodStates,
  events: MonthPeriodEvents,
  input: MonthPeriodInput,
  streams: {
    reloadRange: (input: { readonly rangeDayCount: MonthRangeDayCount }) =>
      reloadOnDataChange(_loadRange(input)).pipe(
        Stream.filter((output) => output._tag === "Loaded"),
        Stream.map((output) => output.view)
      ),
  },
  effects: {
    loadRange: _loadRange,
  },
}).handle({
  initial: {
    target: "Range",
    data: ({ input }) => ({ rangeDayCount: input.rangeDayCount }),
  },
  states: {
    Range: {
      initial: { target: "Range.Loading" },
      on: {
        SelectRange: {
          target: "Range",
          reenter: true,
          guard: ({ event, state }) =>
            event.rangeDayCount !== state.rangeDayCount,
          data: ({ event }) => ({ rangeDayCount: event.rangeDayCount }),
        },
      },
      states: {
        Loading: {
          invoke: {
            src: "loadRange",
            input: ({ ancestors }) => ({
              rangeDayCount: ancestors.Range.rangeDayCount,
            }),
            onDone: {
              branches: [
                { target: "Range.Failed" },
                { target: "Range.NoPlans" },
                { target: "Range.Ready" },
              ],
              resolve: ({ output, select }) =>
                Match.value(output).pipe(
                  Match.tagsExhaustive({
                    Failed: ({ message }) =>
                      select.target("Range.Failed", { data: { message } }),
                    Loaded: ({ view }) =>
                      select.target("Range.Ready", { data: { view } }),
                    NoPlans: () => select.target("Range.NoPlans"),
                  })
                ),
            },
          },
        },
        Failed: { on: { Refresh: { target: "Range.Loading" } } },
        NoPlans: { on: { Refresh: { target: "Range.Loading" } } },
        Ready: {
          initial: { target: "Range.Ready.Idle" },
          invoke: {
            src: "reloadRange",
            input: ({ ancestors }) => ({
              rangeDayCount: ancestors.Range.rangeDayCount,
            }),
            onElement: {
              update: { "Range.Ready": ({ element }) => ({ view: element }) },
            },
            onDone: { stay: true },
          },
          states: {
            Idle: { on: { Refresh: { target: "Range.Ready.Refreshing" } } },
            Refreshing: {
              invoke: {
                src: "loadRange",
                input: ({ ancestors }) => ({
                  rangeDayCount: ancestors.Range.rangeDayCount,
                }),
                onDone: {
                  branches: [
                    { target: "Range.Failed" },
                    { target: "Range.NoPlans" },
                    { target: "Range.Ready.Idle", update: "Range.Ready" },
                  ],
                  resolve: ({ output, select }) =>
                    Match.value(output).pipe(
                      Match.tagsExhaustive({
                        Failed: ({ message }) =>
                          select.target("Range.Failed", { data: { message } }),
                        Loaded: ({ view }) =>
                          select.target("Range.Ready.Idle", {
                            update: { "Range.Ready": { view } },
                          }),
                        NoPlans: () => select.target("Range.NoPlans"),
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
