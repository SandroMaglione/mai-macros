import { Array, Data, Effect, HashMap, HashSet, Option, Schema } from "effect";

import {
  dateKeyDayDifference,
  dateKeyIsoWeekday,
  shiftDateKey,
} from "./date-key-arithmetic.ts";
import { DateKey, NutrientTargetSemantics } from "./domain.ts";
import {
  evaluateNutrientTarget,
  getPlanNutrientTarget,
  getPlanNutrientTargetAmount,
  type NutrientName,
  NutrientNames,
} from "./reporting.ts";
import type { BodyWeightReportRange } from "./services/body-weight-reports.ts";
import {
  countedNutritionDays,
  type NutritionReportDay,
  type NutritionReportRange,
} from "./services/nutrition-reports.ts";
import { isNutrientTargetStatusOnTarget } from "./target-margin.ts";
import { dateKeysInRange } from "./utils.ts";

export const NeedsAttentionMinimumOffTargetDays = 2;

export const NeedsAttentionMinimumOffTargetShare = 0.25;

export const WeightTrendLookbackDays = 14;

export const EnergyPerKilogramBodyWeightKcal = 7700;

export const MaintenanceMinimumWeightSpanDays = 14;

export const MaintenanceMinimumCountedDays = 10;

export const MaintenanceMinimumCountedDayShare = 0.7;

export const MaintenanceMinimumWeighIns = 6;

export const MaintenanceMinimumWeighInsPerWeek = 2;

export const MaintenanceMaximumEstimatedEnergyShare = 0.25;

export const MaintenanceEstimateMethod = {
  formula:
    "maintenanceKcalPerDay = averageIntakeKcal - weightTrendChangeKilograms * energyPerKilogramKcal / weightTrendSpanDays",
  energyPerKilogramKcal: EnergyPerKilogramBodyWeightKcal,
  source:
    "Energy content of body-weight change: the conventional 3,500 kcal per pound (about 7,700 kcal per kilogram), Wishnofsky M. Caloric equivalents of gained or lost weight. Am J Clin Nutr. 1958;6(5):542-546. It approximates mixed fat and lean tissue and is used here only to back-calculate expenditure from an observed trend, not to predict future change.",
} as const;

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const Share = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

export const NutrientNameSchema = Schema.Literals(NutrientNames);

export const PeriodDayState = Schema.Literals([
  "absent",
  "not-recorded",
  "fasting",
  "eating-without-entries",
  "eating",
]).annotate({
  description:
    "Absent: no daily log. Eating-without-entries: an eating log with nothing recorded, which is unknown intake, not zero.",
});

export type PeriodDayState = typeof PeriodDayState.Type;

export const PeriodDayTiming = Schema.Literals(["past", "today", "future"]);

export type PeriodDayTiming = typeof PeriodDayTiming.Type;

export const PeriodDayNutrientStatus = Schema.Literals([
  "on-target",
  "above",
  "below",
  "in-progress",
  "incomplete",
  "no-target",
  "not-counted",
]).annotate({
  description:
    "On-target, above and below are only given for counted days whose value for the nutrient is fully known. In-progress marks today.",
});

export type PeriodDayNutrientStatus = typeof PeriodDayNutrientStatus.Type;

export const PeriodDayNutrient = Schema.Struct({
  value: Schema.NullOr(Schema.Finite).annotate({
    description:
      "Sum of known values, including estimated ones. Null when no entry has a known value.",
  }),
  estimatedValue: Schema.Finite,
  unknownEntryCount: Count,
  target: Schema.NullOr(Schema.Finite),
  status: PeriodDayNutrientStatus,
});

export type PeriodDayNutrient = typeof PeriodDayNutrient.Type;

export const PeriodDay = Schema.Struct({
  dateKey: DateKey,
  state: PeriodDayState,
  timing: PeriodDayTiming,
  isInProgress: Schema.Boolean,
  isCounted: Schema.Boolean,
  entryCount: Count,
  nutrients: Schema.Record(NutrientNameSchema, PeriodDayNutrient),
});

export type PeriodDay = typeof PeriodDay.Type;

export const PeriodDayAccounting = Schema.Struct({
  calendarDayCount: Count,
  elapsedDayCount: Count.annotate({
    description: "Past days plus today when today is in the range.",
  }),
  pastDayCount: Count,
  futureDayCount: Count,
  includesToday: Schema.Boolean,
  lastDayInProgress: Schema.Boolean,
  daysWithEntries: Count,
  eatingDayCount: Count,
  eatingWithoutEntriesDayCount: Count,
  fastingDayCount: Count,
  notRecordedDayCount: Count,
  absentDayCount: Count,
  loggedDayCount: Count.annotate({
    description:
      "Days up to today that the user logged: eating days with at least one entry plus fasting days.",
  }),
  countedDayCount: Count.annotate({
    description:
      "Past eating days with at least one entry. Every average is over counted days.",
  }),
});

export type PeriodDayAccounting = typeof PeriodDayAccounting.Type;

export const PeriodNutrientSummary = Schema.Struct({
  average: Schema.NullOr(Schema.Finite),
  dayCount: Count.annotate({
    description:
      "Counted days in the average: those where every entry has a known value for this nutrient.",
  }),
  incompleteDayCount: Count,
  averageTarget: Schema.NullOr(Schema.Finite),
  semantics: NutrientTargetSemantics,
  evaluatedDayCount: Count,
  onTargetDayCount: Count,
  aboveDayCount: Count,
  belowDayCount: Count,
  estimatedShare: Schema.NullOr(Share),
});

export type PeriodNutrientSummary = typeof PeriodNutrientSummary.Type;

export const OffTargetDay = Schema.Struct({
  dateKey: DateKey,
  status: Schema.Literals(["above", "below"]),
  value: Schema.Finite,
  target: Schema.Finite,
});

export type OffTargetDay = typeof OffTargetDay.Type;

export const RepeatedOffTargetNutrient = Schema.Struct({
  nutrientName: NutrientNameSchema,
  semantics: NutrientTargetSemantics,
  evaluatedDayCount: Count,
  days: Schema.NonEmptyArray(OffTargetDay),
});

export type RepeatedOffTargetNutrient = typeof RepeatedOffTargetNutrient.Type;

export const UnrecordedDay = Schema.Struct({
  dateKey: DateKey,
  state: Schema.Literals(["absent", "eating-without-entries"]),
});

export type UnrecordedDay = typeof UnrecordedDay.Type;

export const PeriodNeedsAttention = Schema.Struct({
  unrecordedDays: Schema.Array(UnrecordedDay),
  repeatedOffTarget: Schema.Array(RepeatedOffTargetNutrient),
});

export type PeriodNeedsAttention = typeof PeriodNeedsAttention.Type;

export const WeightTrendPoint = Schema.Struct({
  dateKey: DateKey,
  weightKilograms: Schema.Finite,
});

export type WeightTrendPoint = typeof WeightTrendPoint.Type;

export const PeriodWeight = Schema.Struct({
  weighIns: Schema.Array(WeightTrendPoint).annotate({
    description:
      "Weigh-ins inside the period, without the outliers left out of the trend.",
  }),
  trendPoints: Schema.Array(WeightTrendPoint).annotate({
    description: "Smoothed trend points inside the period, oldest first.",
  }),
  start: Schema.NullOr(WeightTrendPoint),
  end: Schema.NullOr(WeightTrendPoint),
  changeKilograms: Schema.NullOr(Schema.Finite),
  spanDays: Count,
  weighInCount: Count,
  excludedOutlierCount: Count,
});

export type PeriodWeight = typeof PeriodWeight.Type;

export const WeightSpanTooShort = Schema.TaggedStruct("WeightSpanTooShort", {
  spanDays: Count,
  minimumSpanDays: Count,
});

export const TooFewCountedDays = Schema.TaggedStruct("TooFewCountedDays", {
  countedDayCount: Count,
  pastDayCount: Count,
  minimumCountedDays: Count,
});

export const TooFewWeighIns = Schema.TaggedStruct("TooFewWeighIns", {
  weighInCount: Count,
  minimumWeighIns: Count,
});

export const EstimatedShareTooHigh = Schema.TaggedStruct(
  "EstimatedShareTooHigh",
  {
    estimatedEnergyShare: Share,
    maximumEstimatedEnergyShare: Share,
  }
);

export const MaintenanceRefusal = Schema.Union([
  WeightSpanTooShort,
  TooFewCountedDays,
  TooFewWeighIns,
  EstimatedShareTooHigh,
]);

export type MaintenanceRefusal = typeof MaintenanceRefusal.Type;

export const MaintenanceEstimateAvailable = Schema.TaggedStruct(
  "MaintenanceEstimateAvailable",
  {
    maintenanceKcalPerDay: Schema.Finite,
    averageIntakeKcal: Schema.Finite.annotate({
      description:
        "Average energy over the counted days and the past fasting days. A fasting day counts with the energy logged on it, 0 when nothing was.",
    }),
    intakeDayCount: Count,
    weightChangeKilograms: Schema.Finite,
    weightSpanDays: Count,
    weighInCount: Count,
    energyBalanceKcalPerDay: Schema.Finite,
    energyPerKilogramKcal: Schema.Finite,
    estimatedEnergyShare: Share,
  }
);

export const MaintenanceEstimateUnavailable = Schema.TaggedStruct(
  "MaintenanceEstimateUnavailable",
  {
    reasons: Schema.NonEmptyArray(MaintenanceRefusal),
  }
);

export const MaintenanceEstimate = Schema.Union([
  MaintenanceEstimateAvailable,
  MaintenanceEstimateUnavailable,
]);

export type MaintenanceEstimate = typeof MaintenanceEstimate.Type;

export const PeriodSummary = Schema.Struct({
  startDateKey: DateKey,
  endDateKey: DateKey,
  todayDateKey: DateKey,
  days: Schema.Array(PeriodDay),
  dayAccounting: PeriodDayAccounting,
  nutrients: Schema.Record(NutrientNameSchema, PeriodNutrientSummary),
  needsAttention: PeriodNeedsAttention,
  weight: PeriodWeight,
  maintenance: MaintenanceEstimate,
});

export type PeriodSummary = typeof PeriodSummary.Type;

export const TrailingAveragePoint = Schema.Struct({
  dateKey: DateKey,
  average: Schema.NullOr(Schema.Finite),
  dayCount: Count,
});

export type TrailingAveragePoint = typeof TrailingAveragePoint.Type;

export class InvalidPeriodRange extends Data.TaggedError("InvalidPeriodRange")<{
  readonly endDateKey: string;
  readonly startDateKey: string;
}> {}

export class PeriodWeightRangeMismatch extends Data.TaggedError(
  "PeriodWeightRangeMismatch"
)<{
  readonly periodEndDateKey: DateKey;
  readonly periodStartDateKey: DateKey;
  readonly weightEndDateKey: DateKey;
  readonly weightStartDateKey: DateKey;
}> {}

const _byNutrient = <A>(make: (nutrientName: NutrientName) => A) => ({
  energyKcal: make("energyKcal"),
  proteinGrams: make("proteinGrams"),
  carbsGrams: make("carbsGrams"),
  fatGrams: make("fatGrams"),
  fiberGrams: make("fiberGrams"),
  sugarGrams: make("sugarGrams"),
  saturatedFatGrams: make("saturatedFatGrams"),
  saltGrams: make("saltGrams"),
});

const _sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

export const completeNutritionDays = ({
  report,
  todayDateKey,
}: {
  readonly report: NutritionReportRange;
  readonly todayDateKey: DateKey;
}): readonly NutritionReportDay[] =>
  countedNutritionDays({ report }).filter(
    (day) =>
      day.dateKey < todayDateKey &&
      Array.isReadonlyArrayNonEmpty(day.mealEntries)
  );

export const trailingPeriodRange = Effect.fn("trailingPeriodRange")(function* ({
  dayCount,
  endDateKey,
}: {
  readonly dayCount: number;
  readonly endDateKey: DateKey;
}) {
  if (!Number.isInteger(dayCount) || dayCount < 1) {
    return yield* new InvalidPeriodRange({
      endDateKey,
      startDateKey: endDateKey,
    });
  }

  const startDateKey = yield* shiftDateKey({
    dateKey: endDateKey,
    days: 1 - dayCount,
  });

  return { endDateKey, startDateKey };
});

export const weekPeriodRange = Effect.fn("weekPeriodRange")(function* ({
  dateKey,
}: {
  readonly dateKey: DateKey;
}) {
  const weekday = yield* dateKeyIsoWeekday({ dateKey });
  const startDateKey = yield* shiftDateKey({ dateKey, days: 1 - weekday });

  return {
    endDateKey: yield* shiftDateKey({ dateKey: startDateKey, days: 6 }),
    startDateKey,
  };
});

export const weightReportRangeForPeriod = Effect.fn(
  "weightReportRangeForPeriod"
)(function* ({
  endDateKey,
  startDateKey,
}: {
  readonly endDateKey: DateKey;
  readonly startDateKey: DateKey;
}) {
  return {
    endDateKey,
    startDateKey: yield* shiftDateKey({
      dateKey: startDateKey,
      days: -WeightTrendLookbackDays,
    }),
  };
});

export const summarizeNutritionPeriod = Effect.fn("summarizeNutritionPeriod")(
  function* ({
    nutrition,
    todayDateKey,
    weight,
  }: {
    readonly nutrition: NutritionReportRange;
    readonly todayDateKey: DateKey;
    readonly weight: BodyWeightReportRange;
  }) {
    const { endDateKey, startDateKey } = nutrition;

    if (weight.startDateKey > startDateKey || weight.endDateKey < endDateKey) {
      return yield* new PeriodWeightRangeMismatch({
        periodEndDateKey: endDateKey,
        periodStartDateKey: startDateKey,
        weightEndDateKey: weight.endDateKey,
        weightStartDateKey: weight.startDateKey,
      });
    }

    const dateKeys = yield* dateKeysInRange({ endDateKey, startDateKey }).pipe(
      Effect.mapError(
        () => new InvalidPeriodRange({ endDateKey, startDateKey })
      )
    );

    if (!Array.isReadonlyArrayNonEmpty(dateKeys)) {
      return yield* new InvalidPeriodRange({ endDateKey, startDateKey });
    }

    const reportDaysByDateKey = HashMap.fromIterable(
      nutrition.days.map((day): readonly [DateKey, NutritionReportDay] => [
        day.dateKey,
        day,
      ])
    );
    const completeDateKeys = HashSet.fromIterable(
      completeNutritionDays({ report: nutrition, todayDateKey }).map(
        (day) => day.dateKey
      )
    );

    const days = Array.map(dateKeys, (dateKey): PeriodDay => {
      const reportDay = HashMap.get(reportDaysByDateKey, dateKey).pipe(
        Option.getOrNull
      );
      const timing: PeriodDayTiming =
        dateKey < todayDateKey
          ? "past"
          : dateKey === todayDateKey
            ? "today"
            : "future";
      const entryCount =
        reportDay === null ? 0 : reportDay.nutrition.entriesCount;
      const state: PeriodDayState =
        reportDay === null
          ? "absent"
          : reportDay.dailyLog.mode !== "eating"
            ? reportDay.dailyLog.mode
            : entryCount > 0
              ? "eating"
              : "eating-without-entries";
      const isCounted = HashSet.has(completeDateKeys, dateKey);
      const isInProgress = timing === "today" && state === "eating";
      const plan = reportDay === null ? nutrition.activePlan : reportDay.plan;

      return {
        dateKey,
        entryCount,
        isCounted,
        isInProgress,
        nutrients: _byNutrient((nutrientName): PeriodDayNutrient => {
          const targetAmount =
            getPlanNutrientTargetAmount({ nutrientName, plan }) ?? null;

          if (reportDay === null) {
            return {
              estimatedValue: 0,
              status: "not-counted",
              target: targetAmount,
              unknownEntryCount: 0,
              value: null,
            };
          }

          const dayNutrition = reportDay.nutrition;
          const unknownEntryCount = dayNutrition.missing[nutrientName];
          const value =
            dayNutrition.coverage[nutrientName] > 0
              ? dayNutrition.totals[nutrientName]
              : null;
          const planTarget = getPlanNutrientTarget({ nutrientName, plan });
          const targetStatus =
            planTarget === undefined
              ? null
              : evaluateNutrientTarget({
                  target: planTarget,
                  value: dayNutrition.totals[nutrientName],
                });
          const status: PeriodDayNutrientStatus = isInProgress
            ? "in-progress"
            : !isCounted
              ? "not-counted"
              : targetStatus === null
                ? "no-target"
                : unknownEntryCount > 0
                  ? "incomplete"
                  : isNutrientTargetStatusOnTarget({ status: targetStatus })
                    ? "on-target"
                    : targetStatus.status === "below"
                      ? "below"
                      : "above";

          return {
            estimatedValue: dayNutrition.estimated[nutrientName],
            status,
            target: targetAmount,
            unknownEntryCount,
            value,
          };
        }),
        state,
        timing,
      };
    });

    const nonFutureDays = days.filter((day) => day.timing !== "future");
    const countStates = (state: PeriodDayState) =>
      nonFutureDays.filter((day) => day.state === state).length;
    const pastDayCount = days.filter((day) => day.timing === "past").length;
    const includesToday = days.some((day) => day.timing === "today");
    const lastDay = Array.lastNonEmpty(days);
    const dayAccounting: PeriodDayAccounting = {
      absentDayCount: countStates("absent"),
      calendarDayCount: days.length,
      countedDayCount: HashSet.size(completeDateKeys),
      daysWithEntries: nonFutureDays.filter((day) => day.entryCount > 0).length,
      eatingDayCount: countStates("eating"),
      eatingWithoutEntriesDayCount: countStates("eating-without-entries"),
      elapsedDayCount: nonFutureDays.length,
      fastingDayCount: countStates("fasting"),
      futureDayCount: days.length - nonFutureDays.length,
      includesToday,
      lastDayInProgress: lastDay.isInProgress,
      loggedDayCount: countStates("eating") + countStates("fasting"),
      notRecordedDayCount: countStates("not-recorded"),
      pastDayCount,
    };

    const countedReportDays = completeNutritionDays({
      report: nutrition,
      todayDateKey,
    });
    const countedPeriodDays = days.filter((day) => day.isCounted);
    const nutrients = _byNutrient((nutrientName): PeriodNutrientSummary => {
      const knownDays = countedReportDays.filter(
        (day) => day.nutrition.missing[nutrientName] === 0
      );
      const total = _sum(
        knownDays.map((day) => day.nutrition.totals[nutrientName])
      );
      const estimated = _sum(
        knownDays.map((day) => day.nutrition.estimated[nutrientName])
      );
      const targetAmounts = knownDays.flatMap((day) => {
        const amount = getPlanNutrientTargetAmount({
          nutrientName,
          plan: day.plan,
        });

        return amount === undefined ? [] : [amount];
      });
      const statuses = countedPeriodDays.map(
        (day) => day.nutrients[nutrientName].status
      );
      const countStatus = (status: PeriodDayNutrientStatus) =>
        statuses.filter((candidate) => candidate === status).length;
      const onTargetDayCount = countStatus("on-target");
      const aboveDayCount = countStatus("above");
      const belowDayCount = countStatus("below");
      const dayCount = knownDays.length;

      return {
        aboveDayCount,
        average: dayCount > 0 ? total / dayCount : null,
        averageTarget:
          dayCount > 0 && targetAmounts.length === dayCount
            ? _sum(targetAmounts) / dayCount
            : null,
        belowDayCount,
        dayCount,
        estimatedShare: total > 0 ? Math.min(1, estimated / total) : null,
        evaluatedDayCount: onTargetDayCount + aboveDayCount + belowDayCount,
        incompleteDayCount: countedReportDays.length - dayCount,
        onTargetDayCount,
        semantics: nutrition.activePlan.targetRules[nutrientName],
      };
    });

    const repeatedOffTarget = NutrientNames.flatMap(
      (nutrientName): readonly RepeatedOffTargetNutrient[] => {
        const offTargetDays = countedPeriodDays.flatMap(
          (day): readonly OffTargetDay[] => {
            const dayNutrient = day.nutrients[nutrientName];

            return (dayNutrient.status === "above" ||
              dayNutrient.status === "below") &&
              dayNutrient.value !== null &&
              dayNutrient.target !== null
              ? [
                  {
                    dateKey: day.dateKey,
                    status: dayNutrient.status,
                    target: dayNutrient.target,
                    value: dayNutrient.value,
                  },
                ]
              : [];
          }
        );
        const evaluatedDayCount = nutrients[nutrientName].evaluatedDayCount;

        return Array.isReadonlyArrayNonEmpty(offTargetDays) &&
          offTargetDays.length >= NeedsAttentionMinimumOffTargetDays &&
          offTargetDays.length / evaluatedDayCount >=
            NeedsAttentionMinimumOffTargetShare
          ? [
              {
                days: offTargetDays,
                evaluatedDayCount,
                nutrientName,
                semantics: nutrients[nutrientName].semantics,
              },
            ]
          : [];
      }
    ).sort((left, right) => right.days.length - left.days.length);

    const needsAttention: PeriodNeedsAttention = {
      repeatedOffTarget,
      unrecordedDays: days.flatMap((day): readonly UnrecordedDay[] =>
        day.timing === "past" &&
        (day.state === "absent" || day.state === "eating-without-entries")
          ? [{ dateKey: day.dateKey, state: day.state }]
          : []
      ),
    };

    const trendPoints = weight.trendPoints.filter(
      (point) => point.dateKey <= endDateKey
    );
    const startPoint = Array.findLast(
      trendPoints,
      (point) => point.dateKey <= startDateKey
    ).pipe(
      Option.orElse(() =>
        Array.findFirst(trendPoints, (point) => point.dateKey >= startDateKey)
      ),
      Option.getOrNull
    );
    const endPoint = Array.last(trendPoints).pipe(Option.getOrNull);
    const isInPeriod = ({ dateKey }: { readonly dateKey: DateKey }) =>
      dateKey >= startDateKey && dateKey <= endDateKey;
    const spanDays =
      startPoint === null || endPoint === null
        ? 0
        : yield* dateKeyDayDifference({
            fromDateKey: startPoint.dateKey,
            toDateKey: endPoint.dateKey,
          });
    const periodWeight: PeriodWeight = {
      changeKilograms:
        startPoint === null || endPoint === null
          ? null
          : endPoint.weightKilograms - startPoint.weightKilograms,
      end: endPoint,
      excludedOutlierCount: weight.outliers.filter((outlier) =>
        isInPeriod(outlier.entry)
      ).length,
      spanDays,
      start: startPoint,
      trendPoints: trendPoints.filter(isInPeriod),
      weighInCount: weight.cleanedEntries.filter(isInPeriod).length,
      weighIns: weight.cleanedEntries.filter(isInPeriod).map((entry) => ({
        dateKey: entry.dateKey,
        weightKilograms: entry.weightKilograms,
      })),
    };

    const intakeDays = [
      ...countedReportDays,
      ...nutrition.days.filter(
        (day) =>
          day.dailyLog.mode === "fasting" &&
          day.dateKey < todayDateKey &&
          isInPeriod(day)
      ),
    ].filter((day) => day.nutrition.missing.energyKcal === 0);
    const intakeTotal = _sum(
      intakeDays.map((day) => day.nutrition.totals.energyKcal)
    );
    const intakeEstimated = _sum(
      intakeDays.map((day) => day.nutrition.estimated.energyKcal)
    );

    return {
      dayAccounting,
      days,
      endDateKey,
      maintenance: estimateMaintenance({
        dayAccounting,
        energy: {
          average: Array.isReadonlyArrayNonEmpty(intakeDays)
            ? intakeTotal / intakeDays.length
            : null,
          dayCount: intakeDays.length,
          estimatedShare:
            intakeTotal > 0 ? Math.min(1, intakeEstimated / intakeTotal) : null,
        },
        weight: periodWeight,
      }),
      needsAttention,
      nutrients,
      startDateKey,
      todayDateKey,
      weight: periodWeight,
    } satisfies PeriodSummary;
  }
);

export const requiredMaintenanceWeighIns = ({
  spanDays,
}: {
  readonly spanDays: number;
}) =>
  Math.max(
    MaintenanceMinimumWeighIns,
    Math.ceil((spanDays / 7) * MaintenanceMinimumWeighInsPerWeek)
  );

export const requiredMaintenanceCountedDays = ({
  pastDayCount,
}: {
  readonly pastDayCount: number;
}) =>
  Math.max(
    MaintenanceMinimumCountedDays,
    Math.ceil(pastDayCount * MaintenanceMinimumCountedDayShare)
  );

export const estimateMaintenance = ({
  dayAccounting,
  energy,
  weight,
}: {
  readonly dayAccounting: PeriodDayAccounting;
  readonly energy: Pick<
    PeriodNutrientSummary,
    "average" | "dayCount" | "estimatedShare"
  >;
  readonly weight: PeriodWeight;
}): MaintenanceEstimate => {
  const minimumWeighIns = requiredMaintenanceWeighIns({
    spanDays: weight.spanDays,
  });
  const minimumCountedDays = requiredMaintenanceCountedDays({
    pastDayCount: dayAccounting.pastDayCount,
  });
  const reasons: readonly MaintenanceRefusal[] = [
    ...(weight.spanDays < MaintenanceMinimumWeightSpanDays
      ? [
          {
            _tag: "WeightSpanTooShort",
            minimumSpanDays: MaintenanceMinimumWeightSpanDays,
            spanDays: weight.spanDays,
          } as const,
        ]
      : []),
    ...(energy.dayCount < minimumCountedDays
      ? [
          {
            _tag: "TooFewCountedDays",
            countedDayCount: energy.dayCount,
            minimumCountedDays,
            pastDayCount: dayAccounting.pastDayCount,
          } as const,
        ]
      : []),
    ...(weight.weighInCount < minimumWeighIns
      ? [
          {
            _tag: "TooFewWeighIns",
            minimumWeighIns,
            weighInCount: weight.weighInCount,
          } as const,
        ]
      : []),
    ...(energy.estimatedShare !== null &&
    energy.estimatedShare > MaintenanceMaximumEstimatedEnergyShare
      ? [
          {
            _tag: "EstimatedShareTooHigh",
            estimatedEnergyShare: energy.estimatedShare,
            maximumEstimatedEnergyShare: MaintenanceMaximumEstimatedEnergyShare,
          } as const,
        ]
      : []),
  ];

  if (Array.isReadonlyArrayNonEmpty(reasons)) {
    return { _tag: "MaintenanceEstimateUnavailable", reasons };
  }

  if (energy.average === null || weight.changeKilograms === null) {
    return {
      _tag: "MaintenanceEstimateUnavailable",
      reasons: [
        {
          _tag: "TooFewCountedDays",
          countedDayCount: energy.dayCount,
          minimumCountedDays,
          pastDayCount: dayAccounting.pastDayCount,
        },
      ],
    };
  }

  const energyBalanceKcalPerDay =
    (weight.changeKilograms * EnergyPerKilogramBodyWeightKcal) /
    weight.spanDays;

  return {
    _tag: "MaintenanceEstimateAvailable",
    averageIntakeKcal: energy.average,
    energyBalanceKcalPerDay,
    energyPerKilogramKcal: EnergyPerKilogramBodyWeightKcal,
    estimatedEnergyShare: energy.estimatedShare ?? 0,
    intakeDayCount: energy.dayCount,
    maintenanceKcalPerDay: energy.average - energyBalanceKcalPerDay,
    weighInCount: weight.weighInCount,
    weightChangeKilograms: weight.changeKilograms,
    weightSpanDays: weight.spanDays,
  };
};

export const trailingNutrientAverages = ({
  nutrientName,
  summary,
  windowDays,
}: {
  readonly nutrientName: NutrientName;
  readonly summary: Pick<PeriodSummary, "days">;
  readonly windowDays: number;
}): readonly TrailingAveragePoint[] =>
  summary.days.map((day, index) => {
    const values = summary.days
      .slice(Math.max(0, index - Math.max(1, windowDays) + 1), index + 1)
      .flatMap((candidate) => {
        const nutrient = candidate.nutrients[nutrientName];

        return candidate.isCounted &&
          nutrient.unknownEntryCount === 0 &&
          nutrient.value !== null
          ? [nutrient.value]
          : [];
      });

    return {
      average: Array.isReadonlyArrayNonEmpty(values)
        ? _sum(values) / values.length
        : null,
      dateKey: day.dateKey,
      dayCount: values.length,
    };
  });
