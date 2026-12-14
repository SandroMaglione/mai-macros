import type * as Domain from "@mai/nutrition/domain";

import { shiftDateKey, todayDateKey } from "./date-keys.ts";

const _dateOf = ({ dateKey }: { readonly dateKey: Domain.DateKey }) =>
  new Date(`${dateKey}T00:00:00`);

export const shortDateLabel = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    weekday: "short",
  }).format(_dateOf({ dateKey }));

export const relativeDayName = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) => {
  const today = todayDateKey();

  if (dateKey === today) return "Today";
  if (dateKey === shiftDateKey({ dateKey: today, days: -1 })) {
    return "Yesterday";
  }
  if (dateKey === shiftDateKey({ dateKey: today, days: 1 })) {
    return "Tomorrow";
  }

  return null;
};

export const dayTitleLabel = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) => {
  const relative = relativeDayName({ dateKey });
  const date = _dateOf({ dateKey });

  return relative === null
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        weekday: "short",
      }).format(date)
    : `${relative}, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date)}`;
};

export const dayBackLabel = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) =>
  relativeDayName({ dateKey }) ??
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    weekday: "short",
  }).format(_dateOf({ dateKey }));

export const monthTitleLabel = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey | string;
}) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(
    new Date(`${dateKey}T00:00:00`)
  );

export const fullDateLabel = ({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey | string;
}) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    weekday: "long",
  }).format(new Date(`${dateKey}T00:00:00`));
