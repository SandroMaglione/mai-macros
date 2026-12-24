import type * as EventDomain from "@mai/event-tracking/domain";
import {
  DayPeriodMinutes,
  LocalEventTimeOrder,
  eventTimeText,
  localEventTime,
  type DayPeriod,
  type LocalEventTime,
} from "@mai/event-tracking/event-time";
import * as Trackers from "@mai/event-tracking/trackers";
import type * as Domain from "@mai/nutrition/domain";
import { Array, Order } from "effect";

import { deviceOffsetMinutes } from "./eaten-time.ts";
import { formatLoggedFoodQuantity } from "./format.ts";
import { mealEntriesByEnergy, mealEntriesEnergyAmount } from "./meal-labels.ts";
import {
  trackerColor,
  trackerEntryText,
  trackerShortDate,
} from "./trackers.ts";

export type TimelineMeal = {
  readonly _tag: "Meal";
  readonly key: string;
  readonly time: LocalEventTime;
  readonly mealId: Domain.MealId;
  readonly title: string;
  readonly energy: string;
  readonly lines: readonly {
    readonly id: string;
    readonly name: string;
    readonly amount: string;
  }[];
};

export type TimelineTracker = {
  readonly _tag: "Tracker";
  readonly key: string;
  readonly time: LocalEventTime;
  readonly tracker: EventDomain.RecordableEvent;
  readonly tint: string;
  readonly value: string;
  readonly text: string;
};

export type TimelineItem = TimelineMeal | TimelineTracker;

export type TimelinePeriod = {
  readonly key: string;
  readonly tracker: EventDomain.RecordableEvent;
  readonly tint: string;
  readonly text: string;
  readonly dates: string;
};

export type DayTimeline = {
  readonly periods: readonly TimelinePeriod[];
  readonly timed: readonly {
    readonly item: TimelineItem;
    readonly minutesToNext: number | null;
  }[];
  readonly untimed: readonly TimelineItem[];
};

type TimelinePlace = {
  readonly minutes: number;
  readonly period: DayPeriod | null;
};

export const dayTimeline = ({
  dateKey,
  foods,
  mealEntries,
  plan,
  recordableEvents,
  recordedEvents,
}: {
  readonly dateKey: string;
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
  readonly plan: Domain.Plan;
  readonly recordableEvents: readonly EventDomain.RecordableEvent[];
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
}): DayTimeline => {
  const trackers = Array.sort(
    recordableEvents,
    Order.mapInput(
      Order.Number,
      (tracker: EventDomain.RecordableEvent) => tracker.position
    )
  );
  const active = trackers.filter((tracker) => tracker.archivedAt === undefined);
  const tracked = trackers.flatMap((tracker) =>
    recordedEvents
      .filter((entry) => entry.recordableEventId === tracker.id)
      .map((entry) => ({
        entry,
        tracker,
        tint: trackerColor({
          index: Math.max(active.indexOf(tracker), 0),
        }),
      }))
  );
  const timedEntries = mealEntries.map((entry) => ({
    entry,
    time: localEventTime({
      at: entry.eatenAt,
      dateKey: entry.dateKey,
      details: entry,
      offsetMinutesAt: deviceOffsetMinutes,
    }),
  }));
  const meals = Array.sort(
    plan.meals,
    Order.mapInput(
      Order.Number,
      (meal: Domain.Plan["meals"][number]) => meal.position
    )
  ).flatMap((meal) => {
    const own = timedEntries.filter(({ entry }) => entry.mealId === meal.id);

    return Array.dedupe(own.map(({ time }) => eventTimeText(time))).flatMap(
      (text): readonly TimelineMeal[] => {
        const together = own.filter(({ time }) => eventTimeText(time) === text);
        const first = together[0];
        const entries = together.map(({ entry }) => entry);

        return first === undefined
          ? []
          : [
              {
                _tag: "Meal",
                key: `${meal.id}:${text ?? ""}`,
                time: first.time,
                mealId: meal.id,
                title: meal.name,
                energy: mealEntriesEnergyAmount({
                  foods,
                  mealEntries: entries,
                }),
                lines: mealEntriesByEnergy({
                  foods,
                  mealEntries: entries,
                }).map(({ food, mealEntry }) => ({
                  id: mealEntry.id,
                  name:
                    mealEntry.kind === "one-off"
                      ? mealEntry.name
                      : (food?.name ?? "Unknown food"),
                  amount:
                    mealEntry.kind === "one-off"
                      ? mealEntry.amountDescription
                      : formatLoggedFoodQuantity({
                          quantity: mealEntry.quantity,
                        }),
                })),
              },
            ];
      }
    );
  });
  const items = Array.sort(
    [
      ...meals,
      ...tracked
        .filter(({ entry }) => !Trackers.isPeriodEntry(entry))
        .map(({ entry, tint, tracker }): TimelineTracker => ({
          _tag: "Tracker",
          key: entry.id,
          time: localEventTime({
            at: entry.occurredAt,
            dateKey: entry.dateKey,
            details: entry,
            offsetMinutesAt: deviceOffsetMinutes,
          }),
          tracker,
          tint,
          value: Trackers.formatEntryValue({ entry, tracker }),
          text: trackerEntryText({ entry, tracker }),
        })),
    ],
    Order.mapInput(LocalEventTimeOrder, (item: TimelineItem) => item.time)
  );

  const timed = items.filter((item) => item.time._tag !== "Unknown");
  const [, places] = Array.mapAccum(
    timed,
    { minutes: 0, period: null },
    (previous: TimelinePlace, { time }) => {
      if (
        time._tag === "Unknown" ||
        (time._tag === "Period" && time.period === previous.period)
      ) {
        return [previous, previous];
      }

      const place: TimelinePlace =
        time._tag === "Clock"
          ? { minutes: time.minutesOfDiaryDay, period: null }
          : {
              minutes:
                (Math.max(
                  DayPeriodMinutes[time.period].start,
                  previous.minutes
                ) +
                  DayPeriodMinutes[time.period].end) /
                2,
              period: time.period,
            };

      return [place, place];
    }
  );

  return {
    periods: tracked
      .filter(({ entry }) => Trackers.isPeriodEntry(entry))
      .map(({ entry, tint, tracker }) => ({
        key: entry.id,
        tracker,
        tint,
        text: trackerEntryText({ entry, tracker }).replaceAll("\n", " · "),
        dates: [
          entry.dateKey < dateKey
            ? `since ${trackerShortDate({ dateKey: entry.dateKey })}`
            : "",
          entry.endDateKey === undefined || entry.endDateKey === dateKey
            ? ""
            : `until ${trackerShortDate({ dateKey: entry.endDateKey })}`,
        ]
          .filter((part) => part !== "")
          .join(", "),
      })),
    timed: Array.zipWith(timed, places, (item, place) => ({
      item,
      place,
    })).map(({ item, place }, index) => {
      const next = places[index + 1];

      return {
        item,
        minutesToNext: next === undefined ? null : next.minutes - place.minutes,
      };
    }),
    untimed: items.filter((item) => item.time._tag === "Unknown"),
  };
};
