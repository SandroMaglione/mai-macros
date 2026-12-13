import { DateTime, Effect, Option, Schema } from "effect";

import { DateKey } from "./domain.ts";
import { InvalidDateKey } from "./utils.ts";

const dayInMilliseconds = 24 * 60 * 60 * 1000;

const _dateKeyNoon = ({ dateKey }: { readonly dateKey: DateKey }) =>
  DateTime.make(`${dateKey}T12:00:00Z`).pipe(
    Option.match({
      onNone: () =>
        Effect.fail(new InvalidDateKey({ boundary: "startDateKey", dateKey })),
      onSome: Effect.succeed,
    })
  );

export const shiftDateKey = Effect.fn("shiftDateKey")(function* ({
  dateKey,
  days,
}: {
  readonly dateKey: DateKey;
  readonly days: number;
}) {
  const noon = yield* _dateKeyNoon({ dateKey });
  const shifted = DateTime.formatIsoDateUtc(DateTime.add(noon, { days }));

  return yield* Schema.decodeEffect(DateKey)(shifted).pipe(
    Effect.mapError(
      () =>
        new InvalidDateKey({ boundary: "generatedDateKey", dateKey: shifted })
    )
  );
});

export const dateKeyDayDifference = Effect.fn("dateKeyDayDifference")(
  function* ({
    fromDateKey,
    toDateKey,
  }: {
    readonly fromDateKey: DateKey;
    readonly toDateKey: DateKey;
  }) {
    const from = yield* _dateKeyNoon({ dateKey: fromDateKey });
    const to = yield* _dateKeyNoon({ dateKey: toDateKey });

    return Math.round(
      (DateTime.toEpochMillis(to) - DateTime.toEpochMillis(from)) /
        dayInMilliseconds
    );
  }
);

export const dateKeyIsoWeekday = Effect.fn("dateKeyIsoWeekday")(function* ({
  dateKey,
}: {
  readonly dateKey: DateKey;
}) {
  const noon = yield* _dateKeyNoon({ dateKey });

  return ((DateTime.getPartUtc(noon, "weekDay") + 6) % 7) + 1;
});
