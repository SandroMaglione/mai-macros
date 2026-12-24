import { DateTime, Order, Schema } from "effect";

const MinutesPerDay = 1440;

const MaxOffsetMinutes = 14 * 60;

export const DayPeriod = Schema.Literals([
  "morning",
  "afternoon",
  "evening",
  "night",
]);

export type DayPeriod = typeof DayPeriod.Type;

export const TimeOffsetMinutes = Schema.Int.check(
  Schema.isBetween({ minimum: -MaxOffsetMinutes, maximum: MaxOffsetMinutes })
);

export const EventTimeDetails = {
  timeOffsetMinutes: Schema.optional(TimeOffsetMinutes).annotate({
    description:
      "Minutes ahead of UTC where the owner was at that time, so the time still reads the same after travelling. Absent on older entries.",
  }),
  timeApproximate: Schema.optional(Schema.Boolean).annotate({
    description: "True when the owner only knew the time roughly.",
  }),
  dayPeriod: Schema.optional(DayPeriod).annotate({
    description:
      "The part of the day, when the owner gave no clock time. Never together with a clock time.",
  }),
};

export type EventTimeDetails = {
  readonly timeOffsetMinutes?: number | undefined;
  readonly timeApproximate?: boolean | undefined;
  readonly dayPeriod?: DayPeriod | undefined;
};

export const storedTimeDetails = ({
  hasClockTime,
  details,
}: {
  readonly hasClockTime: boolean;
  readonly details: EventTimeDetails;
}): EventTimeDetails =>
  hasClockTime
    ? {
        ...(details.timeOffsetMinutes === undefined
          ? {}
          : { timeOffsetMinutes: details.timeOffsetMinutes }),
        ...(details.timeApproximate === true ? { timeApproximate: true } : {}),
      }
    : details.dayPeriod === undefined
      ? {}
      : { dayPeriod: details.dayPeriod };

export const NoTimeDetails = {
  timeOffsetMinutes: undefined,
  timeApproximate: undefined,
  dayPeriod: undefined,
};

export type LocalEventTime =
  | {
      readonly _tag: "Clock";
      readonly approximate: boolean;
      readonly minutesOfDiaryDay: number;
      readonly text: string;
    }
  | { readonly _tag: "Period"; readonly period: DayPeriod }
  | { readonly _tag: "Unknown" };

const _pad = (value: number) => String(value).padStart(2, "0");

export const localEventTime = ({
  at,
  dateKey,
  details,
  offsetMinutesAt,
}: {
  readonly at: DateTime.Utc | undefined;
  readonly dateKey: string;
  readonly details: EventTimeDetails;
  readonly offsetMinutesAt: (millis: number) => number;
}): LocalEventTime => {
  if (at === undefined) {
    return details.dayPeriod === undefined
      ? { _tag: "Unknown" }
      : { _tag: "Period", period: details.dayPeriod };
  }

  const millis = DateTime.toEpochMillis(at);
  const offset = details.timeOffsetMinutes ?? offsetMinutesAt(millis);
  const localMinutes = Math.floor(millis / 60_000) + offset;
  const dayStart = Date.parse(`${dateKey}T00:00:00Z`) / 60_000;
  const minutes =
    ((localMinutes % MinutesPerDay) + MinutesPerDay) % MinutesPerDay;

  return {
    _tag: "Clock",
    approximate: details.timeApproximate === true,
    minutesOfDiaryDay: localMinutes - dayStart,
    text: `${_pad(Math.floor(minutes / 60))}:${_pad(minutes % 60)}`,
  };
};

const PeriodLabels: Record<DayPeriod, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  night: "Night",
};

export const eventTimeText = (time: LocalEventTime): string | null =>
  time._tag === "Clock"
    ? `${time.approximate ? "~" : ""}${time.text}`
    : time._tag === "Period"
      ? PeriodLabels[time.period]
      : null;

export const DayPeriodMinutes: Record<
  DayPeriod,
  { readonly start: number; readonly end: number }
> = {
  morning: { start: 6 * 60, end: 12 * 60 },
  afternoon: { start: 12 * 60, end: 18 * 60 },
  evening: { start: 18 * 60, end: 22 * 60 },
  night: { start: 22 * 60, end: MinutesPerDay },
};

export const LocalEventTimeOrder: Order.Order<LocalEventTime> = Order.mapInput(
  Order.Number,
  (time: LocalEventTime) =>
    time._tag === "Clock"
      ? time.minutesOfDiaryDay
      : time._tag === "Period"
        ? DayPeriodMinutes[time.period].end - 0.5
        : Number.POSITIVE_INFINITY
);
