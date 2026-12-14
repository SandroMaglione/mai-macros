import type * as Domain from "@mai/nutrition/domain";

const _dateKeyPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

const _pad = (value: number) => value.toString().padStart(2, "0");

export const dateKeyFromDate = ({ date }: { readonly date: Date }) => {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("Invalid date");
  }

  return [
    date.getFullYear().toString().padStart(4, "0"),
    _pad(date.getMonth() + 1),
    _pad(date.getDate()),
  ].join("-");
};

export const shiftDateKey = ({
  dateKey,
  days,
}: {
  readonly dateKey: Domain.DateKey | string;
  readonly days: number;
}) => {
  const match = _dateKeyPattern.exec(dateKey);

  if (match === null) {
    throw new RangeError(`Invalid date key: ${dateKey}`);
  }

  const [, yearString, monthString, dayString] = match;
  const year = Number(yearString);
  const month = Number(monthString);
  const day = Number(dayString);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new RangeError(`Invalid date key: ${dateKey}`);
  }

  date.setDate(date.getDate() + days);

  return dateKeyFromDate({ date });
};

export const todayDateKey = () => dateKeyFromDate({ date: new Date() });

export const shiftMonthStart = ({
  dateKey,
  months,
}: {
  readonly dateKey: Domain.DateKey | string;
  readonly months: number;
}) => {
  const match = _dateKeyPattern.exec(dateKey);

  if (match === null) {
    throw new RangeError(`Invalid date key: ${dateKey}`);
  }

  const [, yearString, monthString] = match;

  return dateKeyFromDate({
    date: new Date(Number(yearString), Number(monthString) - 1 + months, 1),
  });
};

export const mondayFirstMonthGrid = ({
  monthStartDateKey,
}: {
  readonly monthStartDateKey: string;
}): readonly (string | null)[] => {
  const first = new Date(`${monthStartDateKey}T00:00:00`);
  const leading = (first.getDay() + 6) % 7;
  const dayCount = new Date(
    first.getFullYear(),
    first.getMonth() + 1,
    0
  ).getDate();
  const cells = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: dayCount }, (_, index) =>
      shiftDateKey({ dateKey: monthStartDateKey, days: index })
    ),
  ];

  return [
    ...cells,
    ...Array.from({ length: (7 - (cells.length % 7)) % 7 }, () => null),
  ];
};
