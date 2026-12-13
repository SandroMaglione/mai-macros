import type * as PeriodSummary from "@mai/nutrition/period-summary";
import type * as Reporting from "@mai/nutrition/reporting";

import { Match } from "effect";

import { formatNumber } from "./format.ts";

const _utcDate = ({ dateKey }: { readonly dateKey: string }) =>
  new Date(`${dateKey}T12:00:00.000Z`);

const _dayMonthFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const _dayFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  timeZone: "UTC",
});

const _monthFormatter = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});

const _weekdayFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
});

const _weekdayShortFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
});

export const periodNutrientLabels = {
  carbsGrams: "Carbs",
  energyKcal: "Calories",
  fatGrams: "Fat",
  fiberGrams: "Fiber",
  proteinGrams: "Protein",
  saltGrams: "Salt",
  saturatedFatGrams: "Sat fat",
  sugarGrams: "Sugar",
} satisfies Record<Reporting.NutrientName, string>;

export const formatDayMonth = ({ dateKey }: { readonly dateKey: string }) =>
  _dayMonthFormatter.format(_utcDate({ dateKey }));

export const formatWeekday = ({ dateKey }: { readonly dateKey: string }) =>
  _weekdayFormatter.format(_utcDate({ dateKey }));

export const formatWeekdayShort = ({ dateKey }: { readonly dateKey: string }) =>
  _weekdayShortFormatter.format(_utcDate({ dateKey }));

export const formatWeekdayInitial = ({
  dateKey,
}: {
  readonly dateKey: string;
}) => formatWeekday({ dateKey }).slice(0, 1);

export const formatDateRange = ({
  endDateKey,
  startDateKey,
}: {
  readonly endDateKey: string;
  readonly startDateKey: string;
}) => {
  const start = _utcDate({ dateKey: startDateKey });
  const end = _utcDate({ dateKey: endDateKey });
  const sameMonth =
    startDateKey.slice(0, 7) === endDateKey.slice(0, 7) &&
    _monthFormatter.format(start) === _monthFormatter.format(end);

  return sameMonth
    ? `${_dayFormatter.format(start)} – ${_dayMonthFormatter.format(end)}`
    : `${_dayMonthFormatter.format(start)} – ${_dayMonthFormatter.format(end)}`;
};

export const formatKcal = ({ value }: { readonly value: number }) =>
  formatNumber({ maximumFractionDigits: 0, value });

export const formatKilograms = ({ value }: { readonly value: number }) =>
  formatNumber({ maximumFractionDigits: 1, minimumFractionDigits: 1, value });

export const formatSignedKilograms = ({
  value,
}: {
  readonly value: number;
}) => {
  const rounded = Math.round(value * 10) / 10;
  const magnitude = formatKilograms({ value: Math.abs(rounded) });

  return rounded === 0
    ? `±${magnitude}`
    : `${rounded < 0 ? "−" : "+"}${magnitude}`;
};

export const formatPercent = ({ share }: { readonly share: number }) =>
  `${Math.round(share * 100)}%`;

export const dayCountLabel = ({ count }: { readonly count: number }) =>
  `${count} ${count === 1 ? "day" : "days"}`;

export const offTargetLabel = ({
  item,
}: {
  readonly item: PeriodSummary.RepeatedOffTargetNutrient;
}) => {
  const above = item.days.filter((day) => day.status === "above").length;
  const below = item.days.length - above;
  const total = `of ${item.evaluatedDayCount} counted ${item.evaluatedDayCount === 1 ? "day" : "days"}`;

  if (above > 0 && below > 0) {
    return `Over on ${above} and under on ${below} ${total}`;
  }

  return above > 0
    ? `${item.semantics === "maximum" ? "Over the limit" : "Over target"} on ${above} ${total}`
    : `Under target on ${below} ${total}`;
};

export const loggedDaysLabel = ({
  dayAccounting,
}: {
  readonly dayAccounting: PeriodSummary.PeriodDayAccounting;
}) =>
  `${dayAccounting.loggedDayCount} of ${dayCountLabel({ count: dayAccounting.elapsedDayCount })}${dayAccounting.futureDayCount > 0 ? " so far" : ""}`;

export const maintenanceRefusalText = ({
  reason,
}: {
  readonly reason: PeriodSummary.MaintenanceRefusal;
}) => {
  return Match.value(reason).pipe(
    Match.tagsExhaustive({
      EstimatedShareTooHigh: ({
        estimatedEnergyShare,
        maximumEstimatedEnergyShare,
      }) =>
        `${formatPercent({ share: estimatedEnergyShare })} of your calories are estimated. It needs ${formatPercent({ share: maximumEstimatedEnergyShare })} or less.`,
      TooFewCountedDays: ({
        countedDayCount,
        minimumCountedDays,
        pastDayCount,
      }) =>
        `${countedDayCount} of the ${dayCountLabel({ count: pastDayCount })} so far have calories fully logged. It needs at least ${minimumCountedDays}.`,
      TooFewWeighIns: ({ minimumWeighIns, weighInCount }) =>
        `You weighed in ${weighInCount} ${weighInCount === 1 ? "time" : "times"}. It needs at least ${minimumWeighIns} over this range.`,
      WeightSpanTooShort: ({ minimumSpanDays, spanDays }) =>
        spanDays === 0
          ? `Weigh in on at least two days, ${minimumSpanDays} days apart or more.`
          : `Your weigh-ins cover ${dayCountLabel({ count: spanDays })}. It needs at least ${minimumSpanDays} to see a trend.`,
    })
  );
};

export const maintenanceRefusalShortText = ({
  reason,
}: {
  readonly reason: PeriodSummary.MaintenanceRefusal;
}) =>
  Match.value(reason).pipe(
    Match.tagsExhaustive({
      EstimatedShareTooHigh: ({ estimatedEnergyShare }) =>
        `${formatPercent({ share: estimatedEnergyShare })} of calories are estimated`,
      TooFewCountedDays: ({ countedDayCount, minimumCountedDays }) =>
        `${countedDayCount} of ${minimumCountedDays} complete days needed`,
      TooFewWeighIns: ({ minimumWeighIns, weighInCount }) =>
        `${weighInCount} of ${minimumWeighIns} weigh-ins needed`,
      WeightSpanTooShort: ({ minimumSpanDays, spanDays }) =>
        `Weigh-ins span ${dayCountLabel({ count: spanDays })} of ${minimumSpanDays} needed`,
    })
  );

export const formatSignedKcal = ({ value }: { readonly value: number }) => {
  const rounded = Math.round(value);

  return rounded === 0
    ? "±0"
    : `${rounded < 0 ? "−" : "+"}${formatKcal({ value: Math.abs(rounded) })}`;
};

export type WeekBarKind =
  | "counted"
  | "in-progress"
  | "missing"
  | "fasting"
  | "not-recorded"
  | "future";

export const weekBarKind = ({
  day,
}: {
  readonly day: PeriodSummary.PeriodDay;
}): WeekBarKind =>
  day.timing === "future"
    ? "future"
    : day.state === "fasting"
      ? "fasting"
      : day.state === "not-recorded"
        ? "not-recorded"
        : day.state === "eating"
          ? day.isInProgress
            ? "in-progress"
            : "counted"
          : day.timing === "today"
            ? "future"
            : "missing";

export const weekDayAccessibilityLabel = ({
  day,
  kind,
}: {
  readonly day: PeriodSummary.PeriodDay;
  readonly kind: WeekBarKind;
}) => {
  const energy = day.nutrients.energyKcal;
  const name = `${formatWeekday({ dateKey: day.dateKey })} ${formatDayMonth({ dateKey: day.dateKey })}`;
  const value =
    energy.value === null ? "" : `${formatKcal({ value: energy.value })} kcal`;
  const estimated =
    energy.estimatedValue > 0
      ? `, ${formatKcal({ value: energy.estimatedValue })} estimated`
      : "";

  return Match.value(kind).pipe(
    Match.when("counted", () => `${name}, ${value}${estimated}`),
    Match.when(
      "in-progress",
      () => `${name}, today so far ${value}${estimated}`
    ),
    Match.when("missing", () => `${name}, nothing recorded`),
    Match.when("fasting", () => `${name}, fasting`),
    Match.when("not-recorded", () => `${name}, marked not recorded`),
    Match.when("future", () => `${name}, not yet`),
    Match.exhaustive
  );
};

export const maintenanceDerivationText = ({
  estimate,
}: {
  readonly estimate: typeof PeriodSummary.MaintenanceEstimateAvailable.Type;
}) => {
  const intake = `You ate ${formatKcal({ value: estimate.averageIntakeKcal })} kcal a day on average over ${dayCountLabel({ count: estimate.intakeDayCount })} fully logged.`;
  const balance = Math.abs(estimate.energyBalanceKcalPerDay);
  const span = dayCountLabel({ count: estimate.weightSpanDays });

  if (balance < 10) {
    return `${intake} Your weight trend held steady over ${span}, so that is about what you burned.`;
  }

  const change = `${formatKilograms({ value: Math.abs(estimate.weightChangeKilograms) })} kg`;

  return `${intake} Your weight trend ${estimate.weightChangeKilograms < 0 ? "fell" : "rose"} ${change} over ${span}. At ${formatKcal({ value: estimate.energyPerKilogramKcal })} kcal per kg, that is about ${formatKcal({ value: balance })} kcal a day ${estimate.energyBalanceKcalPerDay < 0 ? "less" : "more"} than you burned.`;
};
