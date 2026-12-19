import { ToolRefused } from "@mai/api/mcp/errors";
import type { ToolRefusalReason } from "@mai/api/mcp/errors";
import { shiftDateKey } from "@mai/nutrition/date-key-arithmetic";
import { DateKey } from "@mai/nutrition/domain";
import type { Plan, PlanMeal } from "@mai/nutrition/domain";
import { localDayAt } from "@mai/nutrition/reminders";
import type { ReminderSettings } from "@mai/nutrition/reminders";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Order,
  Schema,
} from "effect";

import { OwnerSettings } from "../services/owner-settings.ts";
import { ReminderEngine } from "../services/reminders.ts";

export const refuse = (options: {
  readonly reason: ToolRefusalReason;
  readonly message: string;
}) => new ToolRefused(options);

const MaxDaysAhead = 366;

const LocalTimePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const _minutesOf = (time: string) => {
  const match = LocalTimePattern.exec(time);
  return match === null
    ? Option.none()
    : Option.some(Number(match[1]) * 60 + Number(match[2]));
};

export interface OwnerNow {
  readonly todayDateKey: DateKey;
  readonly minutesOfDay: number;
  readonly timeZone: string;
}

export interface EatenTime {
  readonly minutes: number;
  readonly millis: number;
}

export interface ResolvedMeal {
  readonly meal: PlanMeal;
  readonly resolvedFrom: "named" | "time-of-day";
}

const _sortedMeals = (plan: Plan) =>
  Array.sort(
    plan.meals,
    Order.mapInput(Order.Number, (meal: PlanMeal) => meal.position)
  );

const _mealNames = (plan: Plan) =>
  _sortedMeals(plan)
    .map((meal) => meal.name)
    .join(", ");

export const mealForTime = (options: {
  readonly plan: Plan;
  readonly minutes: number;
  readonly settings: ReminderSettings;
}): Option.Option<PlanMeal> => {
  const meals = _sortedMeals(options.plan);
  const deadlines = meals.map((meal, index) => {
    const override = options.settings.meals.overrides.find(
      (candidate) => candidate.mealId === meal.id
    );
    return Option.flatMap(
      Option.fromNullishOr(
        override?.time ?? options.settings.meals.defaultTimes[index]
      ),
      _minutesOf
    );
  });
  const index = deadlines.findIndex(
    (deadline) => Option.isSome(deadline) && options.minutes <= deadline.value
  );
  return Option.orElse(Array.get(meals, index), () => Array.last(meals));
};

export class OwnerDay extends Context.Service<
  OwnerDay,
  {
    readonly now: Effect.Effect<OwnerNow>;
    readonly resolveDate: (options: {
      readonly date: string | undefined;
      readonly allowFuture: boolean;
    }) => Effect.Effect<DateKey, ToolRefused>;
    readonly resolveTime: (options: {
      readonly dateKey: DateKey;
      readonly time: string | undefined;
    }) => Effect.Effect<Option.Option<EatenTime>, ToolRefused>;
    readonly resolveMeal: (options: {
      readonly plan: Plan;
      readonly dateKey: DateKey;
      readonly meal: string | undefined;
      readonly minutes: number | undefined;
    }) => Effect.Effect<ResolvedMeal, ToolRefused>;
    readonly findMeal: (options: {
      readonly plan: Plan;
      readonly meal: string;
    }) => Effect.Effect<PlanMeal, ToolRefused>;
    readonly localDateTime: (millis: number) => Effect.Effect<string>;
    readonly localTime: Effect.Effect<(millis: number) => string>;
  }
>()("@mai/server/mcp/OwnerDay") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const settings = yield* OwnerSettings;
      const engine = yield* ReminderEngine;
      const timeZone = settings.timeZone.pipe(
        Effect.map((zone) => zone ?? "UTC"),
        Effect.orDie
      );
      const now = Effect.gen(function* () {
        const zone = yield* timeZone;
        const day = yield* localDayAt({
          now: yield* DateTime.now,
          timeZone: zone,
        }).pipe(Effect.orDie);
        return {
          todayDateKey: day.localDateKey,
          minutesOfDay: day.localMinutesOfDay,
          timeZone: zone,
        };
      });

      const resolveDate = Effect.fn("OwnerDay.resolveDate")(
        function* (options: {
          readonly date: string | undefined;
          readonly allowFuture: boolean;
        }) {
          const owner = yield* now;
          const input = (options.date ?? "today").trim().toLowerCase();
          if (input === "today") {
            return owner.todayDateKey;
          }
          if (input === "yesterday") {
            return yield* shiftDateKey({
              dateKey: owner.todayDateKey,
              days: -1,
            }).pipe(Effect.orDie);
          }
          const decoded = Schema.decodeOption(DateKey)(input).pipe(
            Option.filter((dateKey) =>
              Option.match(DateTime.make(`${dateKey}T12:00:00Z`), {
                onNone: () => false,
                onSome: (parsed) =>
                  DateTime.formatIsoDateUtc(parsed) === dateKey,
              })
            )
          );
          if (Option.isNone(decoded)) {
            return yield* refuse({
              reason: "invalid-date",
              message: `"${options.date ?? ""}" is not a date. Use YYYY-MM-DD, today or yesterday.`,
            });
          }
          if (!options.allowFuture && decoded.value > owner.todayDateKey) {
            return yield* refuse({
              reason: "future-date",
              message: `${decoded.value} is in the future: today is ${owner.todayDateKey} in the owner's time zone (${owner.timeZone}). This takes only today or an earlier day.`,
            });
          }
          const lastDateKey = yield* shiftDateKey({
            dateKey: owner.todayDateKey,
            days: MaxDaysAhead,
          }).pipe(Effect.orDie);
          if (decoded.value > lastDateKey) {
            return yield* refuse({
              reason: "future-date",
              message: `${decoded.value} is more than a year ahead: today is ${owner.todayDateKey} in the owner's time zone (${owner.timeZone}). Use a day up to ${lastDateKey}.`,
            });
          }
          return decoded.value;
        }
      );

      const findMeal = (options: {
        readonly plan: Plan;
        readonly meal: string;
      }) => {
        const wanted = options.meal.trim().toLowerCase();
        return Option.match(
          Array.findFirst(
            options.plan.meals,
            (candidate) =>
              candidate.id === options.meal ||
              candidate.name.trim().toLowerCase() === wanted
          ),
          {
            onNone: () =>
              Effect.fail(
                refuse({
                  reason: "unknown-meal",
                  message: `The plan "${options.plan.name}" has no meal "${options.meal}". Its meals are: ${_mealNames(options.plan)}.`,
                })
              ),
            onSome: Effect.succeed,
          }
        );
      };

      const resolveTime = Effect.fn("OwnerDay.resolveTime")(
        function* (options: {
          readonly dateKey: DateKey;
          readonly time: string | undefined;
        }) {
          const input = (options.time ?? "").trim().toLowerCase();
          if (input === "") {
            return Option.none<EatenTime>();
          }
          const owner = yield* now;
          if (input === "now") {
            if (options.dateKey !== owner.todayDateKey) {
              return yield* refuse({
                reason: "invalid-input",
                message: `"now" is only for today, ${owner.todayDateKey}. For ${options.dateKey}, give the time as HH:MM, or leave time out when the owner does not know it.`,
              });
            }
            return Option.some({
              minutes: owner.minutesOfDay,
              millis: DateTime.toEpochMillis(yield* DateTime.now),
            });
          }
          const minutes = _minutesOf(input);
          const [year, month, day] = options.dateKey.split("-").map(Number);
          const zoned = Option.flatMap(minutes, (value) =>
            DateTime.makeZoned(
              {
                year,
                month,
                day,
                hour: Math.floor(value / 60),
                minute: value % 60,
              },
              {
                timeZone: owner.timeZone,
                adjustForTimeZone: true,
                disambiguation: "compatible",
              }
            )
          );
          if (Option.isNone(minutes) || Option.isNone(zoned)) {
            return yield* refuse({
              reason: "invalid-input",
              message: `"${options.time ?? ""}" is not a time. Use HH:MM on a 24-hour clock, such as 13:30, or now.`,
            });
          }
          return Option.some({
            minutes: minutes.value,
            millis: DateTime.toEpochMillis(zoned.value),
          });
        }
      );

      const resolveMeal = Effect.fn("OwnerDay.resolveMeal")(
        function* (options: {
          readonly plan: Plan;
          readonly dateKey: DateKey;
          readonly meal: string | undefined;
          readonly minutes: number | undefined;
        }) {
          if (options.meal !== undefined && options.meal.trim() !== "") {
            const meal = yield* findMeal({
              plan: options.plan,
              meal: options.meal,
            });
            return { meal, resolvedFrom: "named" as const };
          }
          const owner = yield* now;
          const minutes =
            options.minutes === undefined
              ? options.dateKey === owner.todayDateKey
                ? Option.some(owner.minutesOfDay)
                : Option.none()
              : Option.some(options.minutes);
          if (Option.isNone(minutes)) {
            return yield* refuse({
              reason: "unknown-meal",
              message: `Say which meal on ${options.dateKey}: ${_mealNames(options.plan)}.`,
            });
          }
          const reminderSettings = yield* engine.settings.pipe(Effect.orDie);
          const meal = mealForTime({
            plan: options.plan,
            minutes: minutes.value,
            settings: reminderSettings,
          });
          if (Option.isNone(meal)) {
            return yield* refuse({
              reason: "no-meal-plan",
              message: `The plan "${options.plan.name}" has no meals.`,
            });
          }
          return { meal: meal.value, resolvedFrom: "time-of-day" as const };
        }
      );

      const localDateTime = (millis: number) =>
        Effect.map(timeZone, (zone) =>
          Option.match(DateTime.zoneMakeNamed(zone), {
            onNone: () => DateTime.formatIso(DateTime.makeUnsafe(millis)),
            onSome: (named) => {
              const parts = DateTime.toParts(
                DateTime.setZone(DateTime.makeUnsafe(millis), named)
              );
              const pad = (value: number) => String(value).padStart(2, "0");
              return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`;
            },
          })
        );

      const localTime = Effect.map(timeZone, (zone) => (millis: number) => {
        const utc = DateTime.makeUnsafe(millis);
        const parts = Option.match(DateTime.zoneMakeNamed(zone), {
          onNone: () => DateTime.toPartsUtc(utc),
          onSome: (named) => DateTime.toParts(DateTime.setZone(utc, named)),
        });
        return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
      });

      return OwnerDay.of({
        now,
        resolveDate,
        resolveTime,
        resolveMeal,
        findMeal,
        localDateTime,
        localTime,
      });
    })
  );
}
