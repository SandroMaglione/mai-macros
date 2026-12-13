import {
  InsightDateRange,
  InsightRangeDayCount,
} from "@mai/machines/insight-range";
import * as Domain from "@mai/nutrition/domain";
import * as PeriodSummary from "@mai/nutrition/period-summary";
import * as BodyWeightReports from "@mai/nutrition/services/body-weight-reports";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, DateTime, Effect, Match, Option, Schema } from "effect";

import { dateKeyFromDate, shiftDateKey } from "../lib/date-keys.ts";
import { formatNumber } from "../lib/format.ts";

const BodyWeightReportPoint = Schema.Struct({
  dateKey: Domain.DateKey,
  weightKilograms: Schema.Number,
});

const BodyWeightReportOutlier = Schema.Struct({
  entry: Domain.BodyWeightEntry,
  residualKilograms: Schema.Number,
});

const BodyWeightReportInsightPart = Schema.Struct({
  text: Schema.String,
  tone: Schema.Literals(["default", "highlight"]),
});

const BodyWeightReportInsight = Schema.Struct({
  id: Schema.String,
  parts: Schema.Array(BodyWeightReportInsightPart),
  text: Schema.String,
  tone: Schema.Literals(["neutral", "positive", "warning"]),
});

const BodyWeightReportRange = Schema.Struct({
  cleanedEntries: Schema.Array(Domain.BodyWeightEntry),
  endDateKey: Domain.DateKey,
  entries: Schema.Array(Domain.BodyWeightEntry),
  insights: Schema.Array(BodyWeightReportInsight),
  latestEntry: Schema.NullOr(Domain.BodyWeightEntry),
  outliers: Schema.Array(BodyWeightReportOutlier),
  stableTrendPoints: Schema.Array(BodyWeightReportPoint),
  startDateKey: Domain.DateKey,
  trendPoints: Schema.Array(BodyWeightReportPoint),
  trendStart: Schema.NullOr(BodyWeightReportPoint).annotate({
    description:
      "Trend point the change is measured from: the last one on or before the start date, else the first one after it. Matches PeriodSummary weight change.",
  }),
  weightedWeightKilograms: Schema.NullOr(Schema.Number),
});

export type BodyWeightReportRange = typeof BodyWeightReportRange.Type;

export const withWarmTrend = ({
  report,
  trendReport,
}: {
  readonly report: BodyWeightReports.BodyWeightReportRange;
  readonly trendReport: BodyWeightReports.BodyWeightReportRange;
}): BodyWeightReportRange => {
  const isInRange = ({ dateKey }: { readonly dateKey: Domain.DateKey }) =>
    dateKey >= report.startDateKey && dateKey <= report.endDateKey;
  const trendPoints = trendReport.trendPoints.filter(
    (point) => point.dateKey <= report.endDateKey
  );

  return {
    ...report,
    insights: report.insights.filter((insight) => insight.id !== "trend"),
    stableTrendPoints: trendReport.stableTrendPoints.filter(isInRange),
    trendPoints: trendPoints.filter(isInRange),
    trendStart: Array.findLast(
      trendPoints,
      (point) => point.dateKey <= report.startDateKey
    ).pipe(
      Option.orElse(() =>
        Array.findFirst(
          trendPoints,
          (point) => point.dateKey >= report.startDateKey
        )
      ),
      Option.getOrNull
    ),
  };
};

export const BodyWeightChartKind = Schema.Literals(["trend", "change"]);

export type BodyWeightChartKind = typeof BodyWeightChartKind.Type;

export const BodyWeightCalendarDates = {
  dateFromDateKey({ dateKey }: { readonly dateKey: Domain.DateKey }) {
    const [yearString, monthString, dayString] = dateKey.split("-");

    return new Date(
      Number(yearString),
      Number(monthString) - 1,
      Number(dayString)
    );
  },
  dateKeyFromDate({
    date,
    fallbackDateKey,
  }: {
    readonly date: Date;
    readonly fallbackDateKey: Domain.DateKey;
  }) {
    return Schema.decodeOption(Domain.DateKey)(dateKeyFromDate({ date })).pipe(
      Option.getOrElse(() => fallbackDateKey)
    );
  },
  range({ dateKey }: { readonly dateKey: Domain.DateKey }) {
    const date = BodyWeightCalendarDates.dateFromDateKey({ dateKey });
    const startDate = new Date(date.getFullYear(), date.getMonth(), 1);
    const endDate = new Date(date.getFullYear(), date.getMonth() + 1, 0);

    return {
      endDateKey: BodyWeightCalendarDates.dateKeyFromDate({
        date: endDate,
        fallbackDateKey: dateKey,
      }),
      startDateKey: BodyWeightCalendarDates.dateKeyFromDate({
        date: startDate,
        fallbackDateKey: dateKey,
      }),
    };
  },
  shiftDateKey({
    dateKey,
    months,
  }: {
    readonly dateKey: Domain.DateKey;
    readonly months: number;
  }) {
    const date = BodyWeightCalendarDates.dateFromDateKey({ dateKey });
    const targetMonthIndex = date.getMonth() + months;
    const targetMonthEndDate = new Date(
      date.getFullYear(),
      targetMonthIndex + 1,
      0
    );
    const targetDate = new Date(
      date.getFullYear(),
      targetMonthIndex,
      Math.min(date.getDate(), targetMonthEndDate.getDate())
    );

    return BodyWeightCalendarDates.dateKeyFromDate({
      date: targetDate,
      fallbackDateKey: dateKey,
    });
  },
};

export function findBodyWeightEntryForDateKey({
  dateKey,
  entries,
}: {
  readonly dateKey: Domain.DateKey;
  readonly entries: readonly Domain.BodyWeightEntry[];
}) {
  return entries.find((entry) => entry.dateKey === dateKey) ?? null;
}

export const BodyWeightRouteChildEvents = Machine.events({
  EditorClosed: {},
  EditorDeleted: {},
  EditorSaved: {},
  ImportClosed: {},
  WeightsImported: {},
});

export const BodyWeightEditorStates = Machine.state({
  fields: {
    dateKey: Domain.DateKey,
    message: Schema.NullOr(Schema.String),
    selectedEntry: Schema.NullOr(Domain.BodyWeightEntry),
    weightInput: Schema.String,
  },
  states: { Deleting: {}, Idle: {}, Saving: {} },
});

export const BodyWeightEditorEvents = Machine.events({
  ChangeWeight: { value: Schema.String },
  Close: {},
  DeleteWeight: {},
  Save: {},
});

export const BodyWeightEditorMachine = Machine.make({
  id: "BodyWeightEditor",
  root: BodyWeightEditorStates,
  events: BodyWeightEditorEvents,
  input: Schema.Struct({
    dateKey: Domain.DateKey,
    selectedEntry: Schema.NullOr(Domain.BodyWeightEntry),
  }),
  parent: Machine.optionalParent(BodyWeightRouteChildEvents),
  effects: {
    deleteBodyWeight: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;

        yield* bodyWeights.delete({ input: { dateKey } });
      }),
    saveBodyWeight: (input: {
      readonly dateKey: Domain.DateKey;
      readonly weightInput: string;
    }) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;

        yield* bodyWeights.save({
          input: {
            dateKey: input.dateKey,
            weightKilograms: input.weightInput,
          },
        });

        return { _tag: "Saved" as const };
      }).pipe(
        Effect.catchTag("SchemaError", () =>
          Effect.succeed({ _tag: "ValidationFailure" as const })
        )
      ),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    message: null,
    selectedEntry: input.selectedEntry,
    weightInput:
      input.selectedEntry === null
        ? ""
        : formatNumber({
            maximumFractionDigits: 2,
            minimumFractionDigits: 2,
            value: input.selectedEntry.weightKilograms,
          }),
  }),
  initial: { target: "Idle" },
  states: {
    Idle: {
      on: {
        ChangeWeight: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              message: null,
              weightInput: event.value,
            }),
          },
        },
        Close: {
          stay: true,
          commands: ({ parent }, enqueue) => {
            if (parent !== undefined) {
              enqueue.sendTo(parent, BodyWeightRouteChildEvents.EditorClosed());
            }
          },
        },
        DeleteWeight: {
          target: "Deleting",
          guard: ({ root }) => root.selectedEntry !== null,
        },
        Save: { target: "Saving" },
      },
    },
    Saving: {
      invoke: {
        src: "saveBodyWeight",
        input: ({ root }) => ({
          dateKey: root.dateKey,
          weightInput: root.weightInput,
        }),
        onDone: {
          branches: [{ target: "Idle", update: "root" }],
          resolve: ({ output, root, parent, select }, enqueue) => {
            if (output._tag === "ValidationFailure") {
              return select.target("Idle", {
                update: {
                  root: {
                    ...root,
                    message: "Enter a positive weight in kilograms.",
                  },
                },
              });
            }

            if (parent !== undefined) {
              enqueue.sendTo(parent, BodyWeightRouteChildEvents.EditorSaved());
            }

            return select.target("Idle", {
              update: { root: { ...root, message: null } },
            });
          },
        },
        onFailure: {
          target: "Idle",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not save this weight.",
              }),
            }),
          },
        },
      },
    },
    Deleting: {
      invoke: {
        src: "deleteBodyWeight",
        input: ({ root }) => root.dateKey,
        onDone: {
          branches: [{ target: "Idle" }],
          resolve: ({ parent, select }, enqueue) => {
            if (parent !== undefined) {
              enqueue.sendTo(
                parent,
                BodyWeightRouteChildEvents.EditorDeleted()
              );
            }

            return select.target("Idle");
          },
        },
        onFailure: {
          target: "Idle",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not delete this weight.",
              }),
            }),
          },
        },
      },
    },
  },
});

export const BodyWeightEditorChild = Machine.child(
  "bodyWeightEditor",
  BodyWeightEditorMachine
);

export const BodyWeightImporterStates = Machine.state({
  fields: {
    input: Schema.String,
    message: Schema.NullOr(Schema.String),
  },
  states: { Idle: {}, Submitting: {} },
});

export const BodyWeightImporterEvents = Machine.events({
  ChangeImportInput: { value: Schema.String },
  Close: {},
  ImportWeights: {},
});

export const BodyWeightImporterMachine = Machine.make({
  id: "BodyWeightImporter",
  root: BodyWeightImporterStates,
  events: BodyWeightImporterEvents,
  parent: Machine.optionalParent(BodyWeightRouteChildEvents),
  effects: {
    importBodyWeights: (text: string) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;

        yield* bodyWeights.importBatch({ input: { text } });

        return { _tag: "Imported" as const };
      }).pipe(
        Effect.catchTag("InvalidBodyWeightBatchImport", (error) => {
          const lineLabel =
            error.lineNumber === null ? null : `Line ${error.lineNumber}`;
          const message = Match.value(error.reason).pipe(
            Match.when(
              "empty-input",
              () => "Paste at least one weight to import."
            ),
            Match.when(
              "invalid-date",
              () => `${lineLabel ?? "A line"} has an invalid date.`
            ),
            Match.when(
              "invalid-line",
              () => `${lineLabel ?? "A line"} should look like 26-06-26 77.40.`
            ),
            Match.when(
              "invalid-weight",
              () => `${lineLabel ?? "A line"} has an invalid weight.`
            ),
            Match.exhaustive
          );

          return Effect.succeed({
            _tag: "ValidationFailure" as const,
            message,
          });
        }),
        Effect.catchTag("SchemaError", () =>
          Effect.succeed({
            _tag: "ValidationFailure" as const,
            message: "Paste one date and weight per line.",
          })
        )
      ),
  },
}).handle({
  root: () => ({ input: "", message: null }),
  initial: { target: "Idle" },
  states: {
    Idle: {
      on: {
        ChangeImportInput: {
          update: {
            root: ({ event }) => ({ input: event.value, message: null }),
          },
        },
        Close: {
          stay: true,
          commands: ({ parent }, enqueue) => {
            if (parent !== undefined) {
              enqueue.sendTo(parent, BodyWeightRouteChildEvents.ImportClosed());
            }
          },
        },
        ImportWeights: { target: "Submitting" },
      },
    },
    Submitting: {
      invoke: {
        src: "importBodyWeights",
        input: ({ root }) => root.input,
        onDone: {
          branches: [{ target: "Idle", update: "root" }],
          resolve: ({ output, root, parent, select }, enqueue) => {
            if (output._tag === "ValidationFailure") {
              return select.target("Idle", {
                update: { root: { ...root, message: output.message } },
              });
            }

            if (parent !== undefined) {
              enqueue.sendTo(
                parent,
                BodyWeightRouteChildEvents.WeightsImported()
              );
            }

            return select.target("Idle", {
              update: { root: { ...root, message: null } },
            });
          },
        },
        onFailure: {
          target: "Idle",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not import these weights.",
              }),
            }),
          },
        },
      },
    },
  },
});

export const BodyWeightImporterChild = Machine.child(
  "bodyWeightImporter",
  BodyWeightImporterMachine
);

const BodyWeightRouteInput = Schema.Struct({
  dateKey: Domain.DateKey,
  reportDateRange: Schema.NullOr(InsightDateRange),
  reportDayCount: InsightRangeDayCount,
});

const BodyWeightRouteFields = Schema.Struct({
  ...BodyWeightRouteInput.fields,
  message: Schema.NullOr(Schema.String),
  monthEntries: Schema.Array(Domain.BodyWeightEntry),
  report: Schema.NullOr(BodyWeightReportRange),
});

type BodyWeightRouteFields = typeof BodyWeightRouteFields.Type;

export const BodyWeightRouteStates = Machine.state({
  fields: BodyWeightRouteFields.fields,
  states: {
    Failed: {},
    Loading: {},
    Ready: {
      states: {
        Closed: {},
        Editing: {},
        ImportingForm: {},
        LoadingMonth: {},
      },
    },
  },
});

export const BodyWeightRouteEvents = Machine.events({
  NextMonth: {},
  OpenImport: {},
  PreviousMonth: {},
  Reload: {},
  SelectDate: { dateKey: Domain.DateKey },
});

function _clearMessage({ root }: { readonly root: BodyWeightRouteFields }) {
  return { ...root, message: null };
}

function _shiftMonth({
  months,
  root,
}: {
  readonly months: number;
  readonly root: BodyWeightRouteFields;
}) {
  return {
    ...root,
    dateKey: BodyWeightCalendarDates.shiftDateKey({
      dateKey: root.dateKey,
      months,
    }),
    message: null,
    monthEntries: [],
  };
}

export const BodyWeightRouteMachine = Machine.make({
  id: "BodyWeightRoute",
  root: BodyWeightRouteStates,
  events: Machine.eventsFromSchemas(
    BodyWeightRouteEvents,
    BodyWeightRouteChildEvents
  ),
  input: BodyWeightRouteInput,
  children: {
    bodyWeightEditor: BodyWeightEditorChild,
    bodyWeightImporter: BodyWeightImporterChild,
  },
  effects: {
    loadBodyWeight: (input: typeof BodyWeightRouteInput.Type) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;
        const reports = yield* BodyWeightReports.BodyWeightReports;
        const monthRange = BodyWeightCalendarDates.range({
          dateKey: input.dateKey,
        });
        const today = yield* Schema.decodeEffect(Domain.DateKey)(
          dateKeyFromDate({ date: yield* DateTime.nowAsDate })
        );
        const endDateKey =
          input.reportDateRange?.endDateKey ??
          (input.dateKey > today ? input.dateKey : today);
        const startDateKey =
          input.reportDateRange?.startDateKey ??
          (yield* Schema.decodeEffect(Domain.DateKey)(
            shiftDateKey({
              dateKey: endDateKey,
              days: -(input.reportDayCount - 1),
            })
          ));
        const range = { endDateKey, startDateKey };
        const { monthEntries, report, trendReport } = yield* Effect.all(
          {
            monthEntries: bodyWeights.listRange({ input: monthRange }),
            report: reports.getRange({ input: range }),
            trendReport: reports.getRange({
              input: yield* PeriodSummary.weightReportRangeForPeriod(range),
            }),
          },
          { concurrency: "unbounded" }
        );

        return { monthEntries, report: withWarmTrend({ report, trendReport }) };
      }),
    loadMonth: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;

        return yield* bodyWeights.listRange({
          input: BodyWeightCalendarDates.range({ dateKey }),
        });
      }),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    message: null,
    monthEntries: [],
    report: null,
    reportDateRange: input.reportDateRange,
    reportDayCount: input.reportDayCount,
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadBodyWeight",
        input: ({ root }) => ({
          dateKey: root.dateKey,
          reportDateRange: root.reportDateRange,
          reportDayCount: root.reportDayCount,
        }),
        onDone: {
          target: "Ready",
          update: {
            root: ({ output, root }) => ({
              ...root,
              monthEntries: output.monthEntries,
              report: output.report,
            }),
          },
        },
        onFailure: {
          target: "Failed",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not load weight data.",
              }),
            }),
          },
        },
      },
    },
    Failed: {
      on: {
        NextMonth: {
          target: "Loading",
          update: { root: ({ root }) => _shiftMonth({ months: 1, root }) },
        },
        PreviousMonth: {
          target: "Loading",
          update: { root: ({ root }) => _shiftMonth({ months: -1, root }) },
        },
        Reload: { target: "Loading", update: { root: _clearMessage } },
      },
    },
    Ready: {
      initial: { target: "Ready.Closed" },
      on: {
        NextMonth: {
          target: "Ready.LoadingMonth",
          update: { root: ({ root }) => _shiftMonth({ months: 1, root }) },
        },
        PreviousMonth: {
          target: "Ready.LoadingMonth",
          update: { root: ({ root }) => _shiftMonth({ months: -1, root }) },
        },
        Reload: { target: "Loading", update: { root: _clearMessage } },
      },
      states: {
        LoadingMonth: {
          invoke: {
            src: "loadMonth",
            input: ({ root }) => root.dateKey,
            onDone: {
              target: "Ready.Closed",
              update: {
                root: ({ output, root }) => ({
                  ...root,
                  message: null,
                  monthEntries: output,
                }),
              },
            },
            onFailure: {
              target: "Ready.Closed",
              update: {
                root: ({ error, root }) => ({
                  ...root,
                  message: remoteFailureMessage({
                    error,
                    fallback: "Could not load this month's weights. Try again.",
                  }),
                }),
              },
            },
          },
        },
        Closed: {
          on: {
            OpenImport: {
              target: "Ready.ImportingForm",
              update: { root: _clearMessage },
            },
            SelectDate: {
              target: "Ready.Editing",
              update: {
                root: ({ event, root }) => ({
                  ...root,
                  dateKey: event.dateKey,
                  message: null,
                }),
              },
            },
          },
        },
        Editing: {
          invoke: {
            src: "bodyWeightEditor",
            input: ({ root }) => ({
              dateKey: root.dateKey,
              selectedEntry:
                findBodyWeightEntryForDateKey({
                  dateKey: root.dateKey,
                  entries: root.monthEntries,
                }) ??
                findBodyWeightEntryForDateKey({
                  dateKey: root.dateKey,
                  entries: root.report?.entries ?? [],
                }),
            }),
          },
          on: {
            EditorClosed: {
              target: "Ready.LoadingMonth",
              update: { root: _clearMessage },
            },
            EditorDeleted: {
              target: "Loading",
              update: { root: _clearMessage },
            },
            EditorSaved: {
              target: "Loading",
              update: { root: _clearMessage },
            },
          },
        },
        ImportingForm: {
          invoke: { src: "bodyWeightImporter" },
          on: {
            ImportClosed: {
              target: "Ready.Closed",
              update: { root: _clearMessage },
            },
            WeightsImported: {
              target: "Loading",
              update: { root: _clearMessage },
            },
          },
        },
      },
    },
  },
});
