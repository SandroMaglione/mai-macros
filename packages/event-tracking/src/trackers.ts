import { Array, Match, Option } from "effect";

import { entryAttributesText, type EntryAttribute } from "./attributes.ts";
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
  readonly attributes?: readonly EntryAttribute[] | undefined;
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
    Match.when("score", () =>
      details.value !== undefined &&
      Number.isInteger(details.value) &&
      details.value >= MinScore &&
      details.value <= MaxScore
        ? Option.none<string>()
        : Option.some(
            `A score is a whole number from ${MinScore} to ${MaxScore}.`
          )
    ),
    Match.when("note", () =>
      details.value !== undefined
        ? Option.some("A note tracker holds text, not a number.")
        : details.note === undefined &&
            !Array.isReadonlyArrayNonEmpty(details.attributes ?? [])
          ? Option.some("A note tracker needs the note's text or an attribute.")
          : Option.none<string>()
    ),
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

export const periodsOverlap = ({
  first,
  second,
}: {
  readonly first: EntryDetails;
  readonly second: EntryDetails;
}): boolean =>
  (first.ongoing === true ||
    second.dateKey <= (first.endDateKey ?? first.dateKey)) &&
  (second.ongoing === true ||
    first.dateKey <= (second.endDateKey ?? second.dateKey));

export const entryAttributeText = ({
  entry,
  tracker,
}: {
  readonly entry: RecordedEvent;
  readonly tracker: RecordableEvent;
}): string =>
  entryAttributesText({
    attributes: tracker.attributes,
    values: entry.attributes,
  });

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

  return rest === 0
    ? `${hours}h`
    : `${hours}h ${String(rest).padStart(2, "0")}`;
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
    Match.when("score", () => {
      const scores = entries.flatMap((entry) =>
        entry.value === undefined ? [] : [entry.value]
      );
      return Array.isReadonlyArrayNonEmpty(scores)
        ? Option.some(
            scores.reduce((total, value) => total + value, 0) / scores.length
          )
        : Option.none<number>();
    }),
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
  const inRange = entries.flatMap((entry) => {
    const dateKeys =
      entry.recordableEventId === tracker.id
        ? entryDateKeysInRange({
            entry,
            startDateKey,
            endDateKey,
            todayDateKey,
          })
        : [];
    return Array.isReadonlyArrayNonEmpty(dateKeys) ? [{ entry, dateKeys }] : [];
  });
  const own = inRange.map(({ entry }) => entry);
  const days = Array.dedupe(inRange.flatMap(({ dateKeys }) => dateKeys));

  return {
    days: days.length,
    entries: own.length,
    value:
      tracker.kind === "note"
        ? Option.none()
        : dayValue({ entries: own, tracker }),
  };
};
