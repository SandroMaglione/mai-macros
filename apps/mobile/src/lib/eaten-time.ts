import type { Domain } from "@mai/nutrition";
import {
  eventTimeText,
  localEventTime,
  type EventTimeDetails,
} from "@mai/event-tracking/event-time";
import { Data, type DateTime, Effect } from "effect";

export class InvalidEatenTime extends Data.TaggedError("InvalidEatenTime")<{
  readonly input: string;
}> {}

const TimePattern = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

export const deviceOffsetMinutes = (millis: number): number =>
  -new Date(millis).getTimezoneOffset();

export type EatenTime = EventTimeDetails & {
  readonly dateKey: Domain.DateKey;
  readonly eatenAt?: DateTime.Utc | undefined;
};

const _localTime = (entry: EatenTime) =>
  localEventTime({
    at: entry.eatenAt,
    dateKey: entry.dateKey,
    details: entry,
    offsetMinutesAt: deviceOffsetMinutes,
  });

export const eatenTimeText = (entry: EatenTime): string | null =>
  eventTimeText(_localTime(entry));

export const eatenTimeInput = (entry: EatenTime): string => {
  const time = _localTime(entry);

  return time._tag === "Clock" ? time.text : "";
};

export const parseEatenTime = ({
  dateKey,
  text,
}: {
  readonly dateKey: Domain.DateKey;
  readonly text: string;
}): Effect.Effect<
  { readonly eatenAt: number | null; readonly timeOffsetMinutes?: number },
  InvalidEatenTime
> => {
  const trimmed = text.trim();
  if (trimmed === "") {
    return Effect.succeed({ eatenAt: null });
  }
  const match = TimePattern.exec(trimmed);
  if (match === null) {
    return Effect.fail(new InvalidEatenTime({ input: trimmed }));
  }
  const eatenAt = new Date(
    Number(dateKey.slice(0, 4)),
    Number(dateKey.slice(5, 7)) - 1,
    Number(dateKey.slice(8, 10)),
    Number(match[1]),
    Number(match[2])
  ).getTime();
  return Effect.succeed({
    eatenAt,
    timeOffsetMinutes: deviceOffsetMinutes(eatenAt),
  });
};

export const eatenTimeChanged = ({
  previous,
  text,
}: {
  readonly previous: EatenTime;
  readonly text: string;
}) => text.trim() !== eatenTimeInput(previous);

export const InvalidEatenTimeMessage =
  "Enter the time as HH:MM, such as 13:30, or leave it empty.";
