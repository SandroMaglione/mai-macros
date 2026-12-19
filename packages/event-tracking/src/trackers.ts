import { Array, Match, Option } from "effect";

import {
  MaxScore,
  MinScore,
  MinutesUnit,
  type DateKey,
  type RecordableEvent,
  type RecordedEvent,
  type TrackerKind,
} from "./domain.ts";

export type EntryDetails = {
  readonly dateKey: string;
  readonly value?: number | undefined;
  readonly note?: string | undefined;
  readonly endDateKey?: string | undefined;
  readonly ongoing?: boolean | undefined;
};

const _scoreMisfit = (value: number | undefined): Option.Option<string> =>
  value !== undefined &&
  Number.isInteger(value) &&
  value >= MinScore &&
  value <= MaxScore
    ? Option.none()
    : Option.some(`A score is a whole number from ${MinScore} to ${MaxScore}.`);

const _noteMisfit = (details: EntryDetails): Option.Option<string> => {
  if (details.value !== undefined) {
    return Option.some("A note tracker holds text, not a number.");
  }

  return details.note === undefined
    ? Option.some("A note tracker needs the note's text.")
    : Option.none();
};

export const entryMisfit = ({
  kind,
  details,
}: {
  readonly kind: TrackerKind;
  readonly details: EntryDetails;
}): Option.Option<string> => {
  const isPeriod = details.ongoing === true || details.endDateKey !== undefined;

  if (kind !== "note" && isPeriod) {
    return Option.some("Only note trackers can cover several days.");
  }

  if (details.ongoing === true && details.endDateKey !== undefined) {
    return Option.some("An entry is either ongoing or has an end day.");
  }

  if (
    details.endDateKey !== undefined &&
    details.endDateKey <= details.dateKey
  ) {
    return Option.some("The end day must come after the first day.");
  }

  return Match.value(kind).pipe(
    Match.when("count", () => Option.none<string>()),
    Match.when("score", () => _scoreMisfit(details.value)),
    Match.when("note", () => _noteMisfit(details)),
    Match.exhaustive
  );
};

export const entryLastDateKey = ({
  entry,
  todayDateKey,
}: {
  readonly entry: RecordedEvent;
  readonly todayDateKey: DateKey;
}): DateKey => {
  if (entry.ongoing) {
    return todayDateKey > entry.dateKey ? todayDateKey : entry.dateKey;
  }

  return entry.endDateKey ?? entry.dateKey;
};

export const entryCoversDate = ({
  entry,
  dateKey,
  todayDateKey,
}: {
  readonly entry: RecordedEvent;
  readonly dateKey: string;
  readonly todayDateKey: DateKey;
}): boolean =>
  entry.dateKey <= dateKey &&
  dateKey <= entryLastDateKey({ entry, todayDateKey });

export const isPeriodEntry = (entry: RecordedEvent): boolean =>
  entry.ongoing || entry.endDateKey !== undefined;

export const entryAmount = (entry: RecordedEvent): number => entry.value ?? 1;

export const formatNumber = (value: number): string =>
  String(Math.round(value * 100) / 100);

export const formatMinutes = (minutes: number): string => {
  const rounded = Math.round(minutes);

  if (rounded < 60) {
    return `${rounded} min`;
  }

  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;

  return rest === 0 ? `${hours}h` : `${hours}h ${rest}`;
};

const _formatAmount = ({
  amount,
  tracker,
}: {
  readonly amount: number;
  readonly tracker: RecordableEvent;
}): string => {
  if (tracker.unit === MinutesUnit) {
    return formatMinutes(amount);
  }

  return tracker.unit === undefined
    ? `×${formatNumber(amount)}`
    : `${formatNumber(amount)} ${tracker.unit}`;
};

export const formatEntryValue = ({
  entry,
  tracker,
}: {
  readonly entry: RecordedEvent;
  readonly tracker: RecordableEvent;
}): string =>
  Match.value(tracker.kind).pipe(
    Match.when("count", () =>
      entry.value === undefined && tracker.unit === undefined
        ? ""
        : _formatAmount({ amount: entryAmount(entry), tracker })
    ),
    Match.when("score", () =>
      entry.value === undefined
        ? ""
        : `${formatNumber(entry.value)}/${MaxScore}`
    ),
    Match.when("note", () => ""),
    Match.exhaustive
  );

const _average = (values: readonly number[]): Option.Option<number> =>
  Array.isReadonlyArrayNonEmpty(values)
    ? Option.some(
        values.reduce((total, value) => total + value, 0) / values.length
      )
    : Option.none();

export const dayValue = ({
  entries,
  tracker,
}: {
  readonly entries: readonly RecordedEvent[];
  readonly tracker: RecordableEvent;
}): Option.Option<number> => {
  if (!Array.isReadonlyArrayNonEmpty(entries)) {
    return Option.none();
  }

  return Match.value(tracker.kind).pipe(
    Match.when("count", () =>
      Option.some(
        entries.reduce((total, entry) => total + entryAmount(entry), 0)
      )
    ),
    Match.when("score", () =>
      _average(
        entries.flatMap((entry) =>
          entry.value === undefined ? [] : [entry.value]
        )
      )
    ),
    Match.when("note", () => Option.some(entries.length)),
    Match.exhaustive
  );
};

export const formatDayValue = ({
  tracker,
  value,
}: {
  readonly tracker: RecordableEvent;
  readonly value: number;
}): string =>
  Match.value(tracker.kind).pipe(
    Match.when("count", () => _formatAmount({ amount: value, tracker })),
    Match.when(
      "score",
      () => `${formatNumber(Math.round(value * 10) / 10)}/${MaxScore}`
    ),
    Match.when("note", () => (value === 1 ? "1 note" : `${value} notes`)),
    Match.exhaustive
  );

export const nextDateKey = (dateKey: string): string => {
  const date = new Date(`${dateKey}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + 1);

  return date.toISOString().slice(0, 10);
};

export const entryDateKeysInRange = ({
  entry,
  startDateKey,
  endDateKey,
  todayDateKey,
}: {
  readonly entry: RecordedEvent;
  readonly startDateKey: string;
  readonly endDateKey: string;
  readonly todayDateKey: DateKey;
}): readonly string[] => {
  const last = entryLastDateKey({ entry, todayDateKey });
  const stop = last > endDateKey ? endDateKey : last;
  const dateKeys: string[] = [];
  let cursor: string =
    entry.dateKey < startDateKey ? startDateKey : entry.dateKey;

  while (cursor <= stop && dateKeys.length < 400) {
    dateKeys.push(cursor);
    cursor = nextDateKey(cursor);
  }

  return dateKeys;
};

export type TrackerRangeSummary = {
  readonly days: number;
  readonly entries: number;
  readonly value: Option.Option<number>;
};

export const summarizeTrackerRange = ({
  entries,
  tracker,
  startDateKey,
  endDateKey,
  todayDateKey,
}: {
  readonly entries: readonly RecordedEvent[];
  readonly tracker: RecordableEvent;
  readonly startDateKey: string;
  readonly endDateKey: string;
  readonly todayDateKey: DateKey;
}): TrackerRangeSummary => {
  const own = entries.filter((entry) => entry.recordableEventId === tracker.id);
  const days = Array.dedupe(
    own.flatMap((entry) =>
      entryDateKeysInRange({ entry, startDateKey, endDateKey, todayDateKey })
    )
  );

  return {
    days: days.length,
    entries: own.length,
    value:
      tracker.kind === "note"
        ? Option.none()
        : dayValue({ entries: own, tracker }),
  };
};
