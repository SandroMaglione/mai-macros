import * as EventDomain from "@mai/event-tracking/domain";
import { eventTimeText, localEventTime } from "@mai/event-tracking/event-time";
import * as Trackers from "@mai/event-tracking/trackers";
import { Option, Schema } from "effect";

import { palette } from "../theme/tokens.ts";
import { dateKeyFromDate } from "./date-keys.ts";
import { deviceOffsetMinutes } from "./eaten-time.ts";

const TrackerColors: readonly string[] = [
  palette.portionAmber,
  palette.portionBlue,
  palette.portionGreen,
  palette.portionRose,
  palette.portionViolet,
  palette.portionSky,
  palette.portionButter,
  palette.portionBrick,
];

export type TrackerCell = {
  readonly dateKey: string;
  readonly fill: number;
  readonly covered: boolean;
};

export const trackerColor = ({ index }: { readonly index: number }): string =>
  TrackerColors[index % TrackerColors.length] ?? palette.portionAmber;

export const recentDateKeys = ({
  todayDateKey,
  days,
}: {
  readonly todayDateKey: string;
  readonly days: number;
}): readonly string[] => {
  const [year, month, day] = todayDateKey.split("-").map(Number);

  return globalThis.Array.from({ length: days }, (_, index) =>
    dateKeyFromDate({
      date: new Date(
        year ?? 1970,
        (month ?? 1) - 1,
        (day ?? 1) - (days - 1 - index)
      ),
    })
  );
};

export const trackerDayEntries = ({
  dateKey,
  entries,
  todayDateKey,
  tracker,
}: {
  readonly dateKey: string;
  readonly entries: readonly EventDomain.RecordedEvent[];
  readonly todayDateKey: EventDomain.DateKey;
  readonly tracker: EventDomain.RecordableEvent;
}): readonly EventDomain.RecordedEvent[] =>
  entries.filter(
    (entry) =>
      entry.recordableEventId === tracker.id &&
      Trackers.entryCoversDate({ entry, dateKey, todayDateKey })
  );

export const trackerCells = ({
  dateKeys,
  entries,
  todayDateKey,
  tracker,
}: {
  readonly dateKeys: readonly string[];
  readonly entries: readonly EventDomain.RecordedEvent[];
  readonly todayDateKey: EventDomain.DateKey;
  readonly tracker: EventDomain.RecordableEvent;
}): readonly TrackerCell[] => {
  const values = dateKeys.map((dateKey) =>
    Trackers.dayValue({
      entries: trackerDayEntries({ dateKey, entries, todayDateKey, tracker }),
      tracker,
    })
  );
  const highest = values.reduce(
    (max, value) =>
      Math.max(
        max,
        Option.getOrElse(value, () => 0)
      ),
    0
  );

  return dateKeys.map((dateKey, index) => {
    const value = values[index] ?? Option.none<number>();

    if (Option.isNone(value)) {
      return { dateKey, fill: 0, covered: false };
    }

    const fill =
      tracker.kind === "score"
        ? value.value / EventDomain.MaxScore
        : tracker.kind === "note" || highest === 0
          ? 1
          : value.value / highest;

    return { dateKey, fill: Math.max(fill, 0.18), covered: true };
  });
};

export const trackerRangeText = ({
  endDateKey,
  entries,
  startDateKey,
  todayDateKey,
  totalDays,
  tracker,
}: {
  readonly endDateKey: string;
  readonly entries: readonly EventDomain.RecordedEvent[];
  readonly startDateKey: string;
  readonly todayDateKey: EventDomain.DateKey;
  readonly totalDays: number;
  readonly tracker: EventDomain.RecordableEvent;
}): string => {
  const summary = Trackers.summarizeTrackerRange({
    endDateKey,
    entries,
    startDateKey,
    todayDateKey,
    tracker,
  });

  if (summary.days === 0) {
    return "None";
  }

  if (tracker.kind === "score") {
    return Option.match(summary.value, {
      onNone: () => `${summary.days} days`,
      onSome: (value) => `avg ${Trackers.formatDayValue({ tracker, value })}`,
    });
  }

  if (tracker.kind === "count" && tracker.unit !== undefined) {
    return Option.match(summary.value, {
      onNone: () => `${summary.days} days`,
      onSome: (value) => Trackers.formatDayValue({ tracker, value }),
    });
  }

  return `${summary.days} of ${totalDays} days`;
};

export const trackerDayText = ({
  entries,
  tracker,
}: {
  readonly entries: readonly EventDomain.RecordedEvent[];
  readonly tracker: EventDomain.RecordableEvent;
}): string => {
  if (tracker.kind === "note") {
    const entry = entries[0];

    return entry === undefined
      ? ""
      : (entry.note ?? Trackers.entryAttributeText({ entry, tracker }));
  }

  if (tracker.kind === "count" && tracker.unit === undefined) {
    const total = Trackers.dayValue({ entries, tracker });

    return Option.match(total, {
      onNone: () => "",
      onSome: (value) => (value === 1 ? "" : Trackers.formatNumber(value)),
    });
  }

  return Option.match(Trackers.dayValue({ entries, tracker }), {
    onNone: () => "",
    onSome: (value) => Trackers.formatDayValue({ tracker, value }),
  });
};

export const trackerKindLabel = ({
  kind,
}: {
  readonly kind: EventDomain.TrackerKind;
}): string =>
  kind === "count" ? "Count" : kind === "score" ? "Score" : "Note";

export const decodeTrackerDateKey = (value: string) =>
  Schema.decodeOption(EventDomain.DateKey)(value);

export const trackerShortDate = ({
  dateKey,
}: {
  readonly dateKey: string;
}): string => {
  const [year, month, day] = dateKey.split("-").map(Number);

  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
  }).format(new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1));
};

export const trackerEntryTimeText = (
  entry: EventDomain.RecordedEvent
): string | null =>
  eventTimeText(
    localEventTime({
      at: entry.occurredAt,
      dateKey: entry.dateKey,
      details: entry,
      offsetMinutesAt: deviceOffsetMinutes,
    })
  );

export const trackerEntryText = ({
  entry,
  tracker,
}: {
  readonly entry: EventDomain.RecordedEvent;
  readonly tracker: EventDomain.RecordableEvent;
}): string =>
  [Trackers.entryAttributeText({ entry, tracker }), entry.note ?? ""]
    .filter((part) => part !== "")
    .join("\n");

export const trackerEntryDates = ({
  entry,
  todayDateKey,
}: {
  readonly entry: EventDomain.RecordedEvent;
  readonly todayDateKey: EventDomain.DateKey;
}): string => {
  const first = trackerShortDate({ dateKey: entry.dateKey });
  const last = Trackers.entryLastDateKey({ entry, todayDateKey });

  return entry.ongoing
    ? `Since ${first}`
    : last === entry.dateKey
      ? first
      : `${first} – ${trackerShortDate({ dateKey: last })}`;
};
