import type { Domain } from "@mai/nutrition";
import { Data, DateTime, Effect } from "effect";

export class InvalidEatenTime extends Data.TaggedError("InvalidEatenTime")<{
  readonly input: string;
}> {}

const _pad = (value: number) => String(value).padStart(2, "0");

const TimePattern = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

export const eatenTimeText = (eatenAt: DateTime.Utc | undefined) => {
  if (eatenAt === undefined) {
    return "";
  }
  const date = new Date(DateTime.toEpochMillis(eatenAt));
  return `${_pad(date.getHours())}:${_pad(date.getMinutes())}`;
};

export const parseEatenTime = ({
  dateKey,
  text,
}: {
  readonly dateKey: Domain.DateKey;
  readonly text: string;
}): Effect.Effect<number | null, InvalidEatenTime> => {
  const trimmed = text.trim();
  if (trimmed === "") {
    return Effect.succeed(null);
  }
  const match = TimePattern.exec(trimmed);
  return match === null
    ? Effect.fail(new InvalidEatenTime({ input: trimmed }))
    : Effect.succeed(
        new Date(
          Number(dateKey.slice(0, 4)),
          Number(dateKey.slice(5, 7)) - 1,
          Number(dateKey.slice(8, 10)),
          Number(match[1]),
          Number(match[2])
        ).getTime()
      );
};

export const eatenTimeChanged = ({
  previous,
  text,
}: {
  readonly previous: DateTime.Utc | undefined;
  readonly text: string;
}) => text.trim() !== eatenTimeText(previous);

export const InvalidEatenTimeMessage =
  "Enter the time as HH:MM, such as 13:30, or leave it empty.";
