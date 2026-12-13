import { ServerFailure } from "@mai/api/errors";
import { reminderCategory } from "@mai/api/notifications";
import {
  RanReminderAction,
  ReminderActionRefused,
  ReminderStatus,
  SentReminder,
  ReminderId,
  SnoozedReminder,
} from "@mai/api/reminders";
import type { RunReminderActionInput } from "@mai/api/reminders";
import { ActivityId } from "@mai/api/activity";
import { Reminders } from "@mai/api/services/reminders";
import { shiftDateKey } from "@mai/nutrition/date-key-arithmetic";
import { DateKey, MealId, isCatalogMealEntry } from "@mai/nutrition/domain";
import {
  ReminderKind,
  ReminderSettings,
  dueReminders,
  localDayAt,
} from "@mai/nutrition/reminders";
import type {
  ReminderDayState,
  ReminderInput,
  ReminderMeal,
  UsualMeal,
} from "@mai/nutrition/reminders";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { NutritionStore } from "@mai/nutrition/services/store";
import {
  Array,
  Clock,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { entryEnergyKcal, sumEnergyKcal } from "../activity/summaries.ts";
import { Alarms } from "./alarms.ts";
import { OwnerSettings } from "./owner-settings.ts";
import { firstNumberOrNull, firstStringOrNull } from "./sql-values.ts";
import { Push } from "./push.ts";
import { PendingActivity } from "./writes.ts";

const SentRow = Schema.Struct({
  reminderId: ReminderId,
  kind: ReminderKind,
  subjectDateKey: DateKey,
  mealId: Schema.NullOr(MealId),
  sentAt: Schema.Int,
  snoozedUntil: Schema.NullOr(Schema.Int),
});

const decodeSettings = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ReminderSettings)
);
const encodeSettings = Schema.encodeEffect(
  Schema.fromJsonString(ReminderSettings)
);

const SentRetentionMillis = 7 * 24 * 60 * 60 * 1000;
const RecentMillis = 2 * 24 * 60 * 60 * 1000;

export const reminderLocalTimes = (settings: ReminderSettings) => [
  ...(settings.weight.enabled ? [settings.weight.time] : []),
  ...(settings.yesterday.enabled ? [settings.yesterday.time] : []),
  ...(settings.meals.enabled
    ? [
        ...settings.meals.defaultTimes,
        ...settings.meals.overrides.flatMap((override) =>
          override.enabled && override.time !== null ? [override.time] : []
        ),
      ]
    : []),
];

export const nextLocalTime = ({
  now,
  timeZone,
  times,
}: {
  readonly now: number;
  readonly timeZone: string;
  readonly times: readonly string[];
}): Option.Option<number> => {
  const zone = DateTime.zoneMakeNamed(timeZone);
  if (Option.isNone(zone) || !Array.isReadonlyArrayNonEmpty(times)) {
    return Option.none();
  }
  const today = DateTime.toParts(
    DateTime.setZone(DateTime.makeUnsafe(now), zone.value)
  );
  const candidates = [0, 1, 2].flatMap((days) =>
    times.flatMap((time) => {
      const [hours = 0, minutes = 0] = time.split(":").map(Number);
      const local = Date.UTC(today.year, today.month - 1, today.day + days);
      const day = new Date(local);
      return Option.toArray(
        DateTime.makeZoned(
          {
            year: day.getUTCFullYear(),
            month: day.getUTCMonth() + 1,
            day: day.getUTCDate(),
            hour: hours,
            minute: minutes,
          },
          { timeZone: zone.value, adjustForTimeZone: true }
        ).pipe(Option.map(DateTime.toEpochMillis))
      );
    })
  );
  const later = candidates.filter((instant) => instant > now);
  return Array.isReadonlyArrayNonEmpty(later)
    ? Option.some(Math.min(...later))
    : Option.none();
};

export class ReminderEngine extends Context.Service<
  ReminderEngine,
  {
    readonly settings: Effect.Effect<ReminderSettings, SqlError>;
    readonly saveSettings: (
      settings: ReminderSettings
    ) => Effect.Effect<void, SqlError>;
    readonly snooze: (
      reminderId: ReminderId
    ) => Effect.Effect<SnoozedReminder, SqlError>;
    readonly evaluate: Effect.Effect<void>;
    readonly reschedule: Effect.Effect<void>;
    readonly refresh: Effect.Effect<void>;
    readonly onAlarm: Effect.Effect<void>;
    readonly status: Effect.Effect<ReminderStatus, SqlError>;
  }
>()("@mai/server/ReminderEngine") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* OwnerSettings;
      const push = yield* Push;
      const alarms = yield* Alarms;
      const store = yield* NutritionStore;
      const dailyLogs = yield* DailyLogs;
      const mealEntries = yield* MealEntries;

      const settings = firstStringOrNull(
        sql`SELECT settings AS value FROM mai_server_reminder_settings WHERE id = 1`
      ).pipe(
        Effect.flatMap((stored) => decodeSettings(stored ?? "{}")),
        Effect.catchTag("SchemaError", Effect.die)
      );

      const sentColumns = sql.literal(`
        reminder_id AS reminderId, kind, subject_date_key AS subjectDateKey,
        meal_id AS mealId, sent_at AS sentAt, snoozed_until AS snoozedUntil
      `);
      const sentSince = SqlSchema.findAll({
        Request: Schema.Int,
        Result: SentRow,
        execute: (since) => sql`
          SELECT ${sentColumns} FROM mai_server_reminders_sent
          WHERE sent_at >= ${since} OR snoozed_until >= ${since}
          ORDER BY sent_at DESC
        `,
      });
      const sentFor = SqlSchema.findAll({
        Request: Schema.Array(Schema.String),
        Result: SentRow,
        execute: (dateKeys) => sql`
          SELECT ${sentColumns} FROM mai_server_reminders_sent
          WHERE ${sql.in("subject_date_key", dateKeys)}
        `,
      });
      const nextSnoozeEnd = (now: number) =>
        firstNumberOrNull(sql`
          SELECT MIN(snoozed_until) AS value FROM mai_server_reminders_sent
          WHERE snoozed_until > ${now}
        `);

      const reschedule = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const timeZone = yield* owner.timeZone;
        const current = yield* settings;
        const reminderAt =
          timeZone === null
            ? Option.none<number>()
            : nextLocalTime({
                now,
                timeZone,
                times: reminderLocalTimes(current),
              });
        const snoozeAt = Option.fromNullishOr(yield* nextSnoozeEnd(now));
        const receiptsAt = yield* push.nextReceiptCheckAt;
        const next = Array.reduce(
          [reminderAt, snoozeAt, receiptsAt].flatMap(Option.toArray),
          Option.none<number>(),
          (earliest, at) =>
            Option.some(
              Option.match(earliest, {
                onNone: () => at,
                onSome: (known) => Math.min(known, at),
              })
            )
        );
        yield* sql`
          UPDATE mai_server_schedule SET next_check_at = ${Option.getOrNull(next)}
          WHERE id = 1
        `;
        yield* Option.match(next, {
          onNone: () => Effect.promise(() => alarms.clear()),
          onSome: (at) =>
            Effect.promise(() => alarms.set(Math.max(0, at - now))),
        });
      }).pipe(
        Effect.catch((error) =>
          Effect.logError("Reminders could not be rescheduled", error)
        )
      );

      const dayState = (dateKey: DateKey) =>
        Effect.gen(function* () {
          const day = yield* dailyLogs
            .open({ input: { dateKey } })
            .pipe(Effect.option);
          const entries = yield* store.findMealEntriesByDate(dateKey);
          const weights = yield* store.findBodyWeightEntryByDateKey(dateKey);
          const state: ReminderDayState = {
            dateKey,
            mode: Option.getOrNull(
              Option.flatMap(day, (opened) =>
                opened._tag === "OpenedDay"
                  ? Option.some(opened.dailyLog.mode)
                  : Option.none()
              )
            ),
            entryCount: entries.length,
            loggedMealIds: Array.dedupe(entries.map((entry) => entry.mealId)),
            weightLogged: Array.isReadonlyArrayNonEmpty(weights),
          };
          return { state, day };
        });

      const evaluate = Effect.gen(function* () {
        const timeZone = yield* owner.timeZone;
        if (timeZone === null) {
          return;
        }
        const devices = yield* push.activeDevices;
        if (!Array.isReadonlyArrayNonEmpty(devices)) {
          return;
        }
        const nowMillis = yield* Clock.currentTimeMillis;
        const now = DateTime.makeUnsafe(nowMillis);
        const { localDateKey, yesterdayDateKey } = yield* localDayAt({
          now,
          timeZone,
        });
        const today = yield* dayState(localDateKey);
        const yesterday = yield* dayState(yesterdayDateKey);
        const plan = Option.map(today.day, (opened) => opened.selectedPlan);
        const meals: readonly ReminderMeal[] = Option.match(plan, {
          onNone: () => [],
          onSome: (selected) =>
            selected.meals.map((meal) => ({
              id: meal.id,
              name: meal.name,
              position: meal.position,
            })),
        });
        const suggestions = yield* Option.match(plan, {
          onNone: () => Effect.succeed([]),
          onSome: (selected) =>
            mealEntries
              .listRepeatSuggestions({
                input: { dateKey: localDateKey, planId: selected.id },
              })
              .pipe(Effect.orElseSucceed(() => [])),
        });
        const usualEntries = suggestions.flatMap(
          (suggestion) => suggestion.usual?.entries ?? []
        );
        const foods = yield* store.findFoodsByIds(
          Array.dedupe(
            usualEntries.filter(isCatalogMealEntry).map((entry) => entry.foodId)
          )
        );
        const usualMeals: readonly UsualMeal[] = suggestions.flatMap(
          (suggestion) =>
            suggestion.usual === null ||
            !Array.isReadonlyArrayNonEmpty(suggestion.usual.entries)
              ? []
              : [
                  {
                    mealId: suggestion.mealId,
                    itemCount: suggestion.usual.entries.length,
                    energyKcal: sumEnergyKcal(
                      suggestion.usual.entries.map((entry) =>
                        entryEnergyKcal({ entry, foods })
                      )
                    ),
                  },
                ]
        );
        const weights = yield* store.listBodyWeightEntries;
        const latest = weights
          .filter((entry) => entry.dateKey <= localDateKey)
          .toSorted((left, right) => left.dateKey.localeCompare(right.dateKey))
          .at(-1);
        const sentRows = yield* sentFor([localDateKey, yesterdayDateKey]);
        const current = yield* settings;
        const input = {
          now,
          timeZone,
          settings: current,
          meals,
          today: today.state,
          yesterday: yesterday.state,
          usualMeals,
          latestWeight:
            latest === undefined
              ? null
              : {
                  dateKey: latest.dateKey,
                  weightKilograms: latest.weightKilograms,
                },
          sent: sentRows
            .filter(
              (row) => row.snoozedUntil === null || row.snoozedUntil > nowMillis
            )
            .map((row) => ({
              kind: row.kind,
              subjectDateKey: row.subjectDateKey,
              mealId: row.mealId,
            })),
        } satisfies ReminderInput;
        const evaluation = yield* dueReminders(input);
        yield* Effect.forEach(
          evaluation.due,
          (reminder) =>
            Effect.gen(function* () {
              yield* sql`
                INSERT INTO mai_server_reminders_sent ${sql.insert({
                  reminder_id: reminder.id,
                  kind: reminder.key.kind,
                  subject_date_key: reminder.key.subjectDateKey,
                  meal_id: reminder.key.mealId,
                  sent_at: nowMillis,
                  snoozed_until: null,
                })}
                ON CONFLICT(reminder_id) DO UPDATE SET
                  sent_at = excluded.sent_at, snoozed_until = NULL
              `;
              yield* push.sendToAll({
                title: reminder.title,
                body: reminder.body,
                categoryId: reminderCategory({
                  kind: reminder.key.kind,
                  actions: reminder.actions,
                }),
                channelId: "reminders",
                collapseId: reminder.id,
                ttlSeconds: 6 * 60 * 60,
                data: {
                  _tag: "Reminder",
                  version: 1,
                  reminderId: reminder.id,
                  kind: reminder.key.kind,
                  subjectDateKey: reminder.key.subjectDateKey,
                  mealId: reminder.key.mealId,
                  actions: reminder.actions,
                },
              });
            }),
          { discard: true }
        );
        yield* sql`
          DELETE FROM mai_server_reminders_sent
          WHERE sent_at < ${nowMillis - SentRetentionMillis}
            AND (snoozed_until IS NULL OR snoozed_until < ${nowMillis})
        `;
      }).pipe(
        Effect.catch((error) =>
          Effect.logError("Reminders could not be evaluated", error)
        )
      );

      const snooze = (reminderId: ReminderId) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const current = yield* settings;
          const until = now + current.snoozeMinutes * 60 * 1000;
          const [kind = "", subjectDateKey = "", ...mealParts] =
            reminderId.split(":");
          yield* sql`
            INSERT INTO mai_server_reminders_sent ${sql.insert({
              reminder_id: reminderId,
              kind,
              subject_date_key: subjectDateKey,
              meal_id: Array.isReadonlyArrayNonEmpty(mealParts)
                ? mealParts.join(":")
                : null,
              sent_at: now,
              snoozed_until: until,
            })}
            ON CONFLICT(reminder_id) DO UPDATE SET snoozed_until = excluded.snoozed_until
          `;
          yield* reschedule;
          return new SnoozedReminder({ reminderId, until });
        });

      const status = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const timeZone = yield* owner.timeZone;
        const nextCheckAt = yield* firstNumberOrNull(
          sql`SELECT next_check_at AS value FROM mai_server_schedule WHERE id = 1`
        );
        const devices = yield* push.activeDevices;
        const recent = yield* sentSince(now - RecentMillis).pipe(
          Effect.catchTag("SchemaError", Effect.die)
        );
        return new ReminderStatus({
          timeZone,
          nextCheckAt,
          deviceCount: devices.length,
          recent: recent.map(
            (row) =>
              new SentReminder({
                ...row,
              })
          ),
        });
      });

      return ReminderEngine.of({
        settings,
        saveSettings: (next) =>
          encodeSettings(next).pipe(
            Effect.flatMap(
              (json) =>
                sql`UPDATE mai_server_reminder_settings SET settings = ${json} WHERE id = 1`
            ),
            Effect.catchTag("SchemaError", Effect.die),
            Effect.andThen(evaluate),
            Effect.andThen(reschedule)
          ),
        snooze,
        evaluate,
        reschedule,
        refresh: Effect.andThen(evaluate, reschedule),
        onAlarm: evaluate.pipe(
          Effect.andThen(push.checkReceipts),
          Effect.andThen(reschedule)
        ),
        status,
      });
    })
  );
}

const _failure = (error: SqlError) =>
  Effect.logError("A reminder operation failed", error).pipe(
    Effect.andThen(
      Effect.fail(
        new ServerFailure({ message: "The server could not save reminders." })
      )
    )
  );

export const RemindersLayer = Layer.effect(
  Reminders,
  Effect.gen(function* () {
    const engine = yield* ReminderEngine;
    const store = yield* NutritionStore;
    const mealEntries = yield* MealEntries;
    const dailyLogs = yield* DailyLogs;

    const refused = ({
      input,
      reason,
      message,
    }: {
      readonly input: RunReminderActionInput;
      readonly reason: ReminderActionRefused["reason"];
      readonly message: string;
    }) =>
      new ReminderActionRefused({
        reminderId: input.reminderId,
        reason,
        message,
      });

    const serverFailure = (cause: unknown) =>
      Effect.logError("A reminder action failed", cause).pipe(
        Effect.andThen(
          Effect.fail(
            new ServerFailure({
              message: "The server could not run the reminder action.",
            })
          )
        )
      );

    const runAction = (input: RunReminderActionInput) =>
      Effect.gen(function* () {
        const action = input.action;
        if (action._tag === "SameAsYesterday") {
          const yesterday = yield* shiftDateKey({
            dateKey: action.dateKey,
            days: -1,
          });
          const entries = (yield* store.findMealEntriesByDate(
            yesterday
          )).filter((entry) => entry.mealId === action.mealId);
          if (!Array.isReadonlyArrayNonEmpty(entries)) {
            return yield* refused({
              input,
              reason: "nothing-to-repeat",
              message: "Nothing was logged in this meal yesterday.",
            });
          }
          yield* mealEntries
            .copyToMeal({
              input: {
                dateKey: action.dateKey,
                mealId: action.mealId,
                mealEntryIds: entries.map((entry) => entry.id),
              },
            })
            .pipe(
              Effect.catchTag("NoMealPlans", () =>
                Effect.fail(
                  refused({
                    input,
                    reason: "no-meal-plan",
                    message: "There is no meal plan to log into.",
                  })
                )
              )
            );
        } else {
          yield* dailyLogs
            .setMode({ input: { dateKey: action.dateKey, mode: "fasting" } })
            .pipe(
              Effect.catchTag("NoMealPlans", () =>
                Effect.fail(
                  refused({
                    input,
                    reason: "no-meal-plan",
                    message: "There is no meal plan for this day.",
                  })
                )
              )
            );
        }
        const pending = yield* PendingActivity;
        return new RanReminderAction({
          activityId: Option.getOrNull(Option.map(pending, ActivityId.make)),
        });
      }).pipe(
        Effect.catchIf(
          (error) => error._tag !== "ReminderActionRefused",
          serverFailure
        )
      );

    return Reminders.of({
      getSettings: () =>
        engine.settings.pipe(Effect.catchTag("SqlError", _failure)),
      setSettings: ({ input }) =>
        engine
          .saveSettings(input)
          .pipe(
            Effect.andThen(engine.settings),
            Effect.catchTag("SqlError", _failure)
          ),
      snooze: ({ input }) =>
        engine
          .snooze(input.reminderId)
          .pipe(Effect.catchTag("SqlError", _failure)),
      runAction: ({ input }) => runAction(input),
      status: () => engine.status.pipe(Effect.catchTag("SqlError", _failure)),
    });
  })
);
