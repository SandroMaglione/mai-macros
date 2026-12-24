import { Timeline } from "@mai/api/mcp/tools";
import type {
  DayStatus,
  GetTimeline,
  TimelineEvent,
  TrackerRangeView,
} from "@mai/api/mcp/tools";
import type { RecordableEvent } from "@mai/event-tracking/domain";
import { LocalEventTimeOrder } from "@mai/event-tracking/event-time";
import type { LocalEventTime } from "@mai/event-tracking/event-time";
import {
  formatDayValue,
  isPeriodEntry,
  summarizeTrackerRange,
} from "@mai/event-tracking/trackers";
import {
  dateKeyDayDifference,
  dateKeyIsoWeekday,
  shiftDateKey,
} from "@mai/nutrition/date-key-arithmetic";
import type { Food, MealEntry, Plan } from "@mai/nutrition/domain";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { NutritionStore } from "@mai/nutrition/services/store";
import { dateKeysInRange } from "@mai/nutrition/utils";
import { Array, Effect, Option, Order } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import { trackerReads, trackerRefusals } from "./tracker-reads.ts";
import { entryView, nutrientsOf } from "./views.ts";

const MaxTimelineDays = 366;
const MaxTimelineDaysWithFood = 62;

const Weekdays: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

interface TimedEvent {
  readonly time: LocalEventTime;
  readonly event: TimelineEvent;
}

export const timelineTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const ownerDay = yield* OwnerDay;
    const reads = yield* trackerReads;
    const bodyWeights = yield* BodyWeights;
    const reports = yield* NutritionReports;
    const nutritionStore = yield* NutritionStore;

    const resolveRange = (params: Tool.Parameters<typeof GetTimeline>) =>
      Effect.gen(function* () {
        const endDateKey = yield* ownerDay.resolveDate({
          date: params.endDate,
          allowFuture: true,
        });
        const startDateKey =
          params.startDate === undefined
            ? yield* shiftDateKey({ dateKey: endDateKey, days: -6 }).pipe(
                Effect.orDie
              )
            : yield* ownerDay.resolveDate({
                date: params.startDate,
                allowFuture: true,
              });
        const dayCount =
          1 +
          (yield* dateKeyDayDifference({
            fromDateKey: startDateKey,
            toDateKey: endDateKey,
          }).pipe(Effect.orDie));
        if (dayCount < 1) {
          return yield* refuse({
            reason: "invalid-date",
            message: "startDate must not come after endDate.",
          });
        }
        return { startDateKey, endDateKey, dayCount };
      });

    const foodEvents = (options: {
      readonly entries: readonly MealEntry[];
      readonly foods: readonly Food[];
      readonly plan: Plan;
      readonly withNutrients: boolean;
    }) =>
      Effect.map(ownerDay.localTime, (timeOf) =>
        Array.sort(
          options.plan.meals,
          Order.mapInput(
            Order.Number,
            (meal: Plan["meals"][number]) => meal.position
          )
        ).flatMap((meal) =>
          options.entries.flatMap((entry): readonly TimedEvent[] => {
            if (entry.mealId !== meal.id) {
              return [];
            }
            const view = entryView({ entry, foods: options.foods, timeOf });
            return [
              {
                time: timeOf({
                  at: entry.eatenAt,
                  dateKey: entry.dateKey,
                  details: entry,
                }),
                event: {
                  type: "food",
                  time: view.time,
                  meal: meal.name,
                  entryId: view.entryId,
                  name: view.name,
                  brand: view.brand,
                  amount: view.amount,
                  estimated: view.nutrientsEstimated,
                  energyKcal: view.nutrients.energyKcal,
                  ...(options.withNutrients
                    ? { nutrients: view.nutrients }
                    : {}),
                },
              },
            ];
          })
        )
      );

    return {
      get_timeline: (params: Tool.Parameters<typeof GetTimeline>) =>
        services.answer(Timeline)(
          trackerRefusals(
            Effect.gen(function* () {
              const owner = yield* ownerDay.now;
              const range = yield* resolveRange(params);
              const { startDateKey, endDateKey, dayCount } = range;
              const only =
                params.trackers === undefined
                  ? null
                  : yield* Effect.forEach(params.trackers, (name) =>
                      reads.findTracker({ name, archived: true })
                    );
              const include =
                params.include ??
                (only === null
                  ? (["food", "trackers", "weight"] as const)
                  : (["trackers"] as const));
              const withFood = include.includes("food");
              const maxDays = withFood
                ? MaxTimelineDaysWithFood
                : MaxTimelineDays;
              if (dayCount > maxDays) {
                return yield* refuse({
                  reason: "invalid-date",
                  message: withFood
                    ? `With food, ask for at most ${maxDays} days at a time. For a longer range, send include with trackers and weight only, or use get_period_summary for the food.`
                    : `Ask for at most ${maxDays} days at a time.`,
                });
              }

              const trackers = (yield* reads.allTrackers).filter(
                (tracker: RecordableEvent) =>
                  include.includes("trackers") &&
                  (only === null ||
                    only.some((candidate) => candidate.id === tracker.id))
              );
              const entries = (yield* reads.listRange(range)).filter((entry) =>
                trackers.some(
                  (tracker) => tracker.id === entry.recordableEventId
                )
              );
              const weights = include.includes("weight")
                ? yield* bodyWeights
                    .listRange({ input: { startDateKey, endDateKey } })
                    .pipe(Effect.orDie)
                : [];
              const logs = yield* nutritionStore
                .findDailyLogsByRange({ startDateKey, endDateKey })
                .pipe(Effect.orDie);
              const foodDays = withFood
                ? yield* reports
                    .getRange({ input: { startDateKey, endDateKey } })
                    .pipe(
                      Effect.map((report) => report.days),
                      Effect.catchTag("NoNutritionReportPlans", () =>
                        Effect.succeed([])
                      ),
                      Effect.orDie
                    )
                : [];
              const timeOf = yield* reads.localTimeOf;
              const dateKeys = yield* dateKeysInRange({
                startDateKey,
                endDateKey,
              }).pipe(Effect.orDie);

              const days = yield* Effect.forEach(dateKeys, (dateKey) =>
                Effect.gen(function* () {
                  const foodDay = foodDays.find(
                    (candidate) => candidate.dateKey === dateKey
                  );
                  const weight = weights.find(
                    (candidate) => candidate.dateKey === dateKey
                  );
                  const dayEntries = entries.filter(
                    (entry) =>
                      entry.dateKey === dateKey && !isPeriodEntry(entry)
                  );
                  if (
                    foodDay === undefined &&
                    weight === undefined &&
                    !Array.isReadonlyArrayNonEmpty(dayEntries)
                  ) {
                    return Option.none();
                  }
                  const food =
                    foodDay === undefined
                      ? []
                      : yield* foodEvents({
                          entries: foodDay.mealEntries,
                          foods: foodDay.entries.flatMap((entry) =>
                            entry.food === null ? [] : [entry.food]
                          ),
                          plan: foodDay.plan,
                          withNutrients: params.nutrients === true,
                        });
                  const tracked = yield* Effect.forEach(dayEntries, (entry) =>
                    Effect.map(
                      reads.entryViews([entry]),
                      Array.map((view): TimedEvent => ({
                        time: timeOf(entry),
                        event: { type: "tracker", ...view },
                      }))
                    )
                  );
                  const nutrients =
                    foodDay === undefined ||
                    !Array.isReadonlyArrayNonEmpty(foodDay.mealEntries)
                      ? null
                      : nutrientsOf(foodDay.nutrition);
                  const weekday = yield* dateKeyIsoWeekday({ dateKey }).pipe(
                    Effect.orDie
                  );
                  const status: DayStatus =
                    logs.find((log) => log.dateKey === dateKey)?.mode ??
                    "no-record";
                  return Option.some({
                    date: dateKey,
                    weekday: Weekdays[weekday - 1] ?? "",
                    status,
                    weightKilograms: weight?.weightKilograms ?? null,
                    energyKcal: nutrients?.energyKcal ?? null,
                    ...(params.nutrients === true && nutrients !== null
                      ? { nutrients }
                      : {}),
                    events: Array.sort(
                      [...food, ...tracked.flat()],
                      Order.mapInput(
                        LocalEventTimeOrder,
                        (timed: TimedEvent) => timed.time
                      )
                    ).map((timed) => timed.event),
                  });
                })
              );

              return {
                startDate: startDateKey,
                endDate: endDateKey,
                trackers: trackers.flatMap(
                  (tracker): readonly TrackerRangeView[] => {
                    const summary = summarizeTrackerRange({
                      entries,
                      tracker,
                      startDateKey,
                      endDateKey,
                      todayDateKey: owner.todayDateKey,
                    });
                    if (summary.entries === 0) {
                      return [];
                    }
                    const value = Option.getOrNull(summary.value);
                    const valueText =
                      value === null
                        ? ""
                        : tracker.kind === "score"
                          ? `, average ${formatDayValue({ tracker, value })}`
                          : `, ${formatDayValue({ tracker, value })} in all`;
                    return [
                      {
                        tracker: tracker.name,
                        emoji: tracker.emoji,
                        kind: tracker.kind,
                        days: summary.days,
                        entries: summary.entries,
                        total: tracker.kind === "count" ? value : null,
                        average: tracker.kind === "score" ? value : null,
                        text: `${tracker.name} on ${summary.days} of ${dayCount} days${valueText}.`,
                      },
                    ];
                  }
                ),
                periods: yield* reads.entryViews(entries.filter(isPeriodEntry)),
                days: Array.getSomes(days),
              };
            })
          )
        ),
    };
  });
