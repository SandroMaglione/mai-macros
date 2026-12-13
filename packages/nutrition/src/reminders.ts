import { Data, DateTime, Effect, Option, Schema } from "effect";

import { shiftDateKey } from "./date-key-arithmetic.ts";
import {
  BodyWeightKilograms,
  DailyLogMode,
  DateKey,
  MealId,
  MealPosition,
  NonEmptyString,
  NonNegativeNumber,
} from "./domain.ts";

export const LocalTime = Schema.String.check(
  Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/)
)
  .annotate({ description: "Local wall-clock time in HH:MM, 24-hour." })
  .pipe(Schema.brand("LocalTime"));

export type LocalTime = typeof LocalTime.Type;

export const IanaTimeZone = Schema.String.check(
  Schema.makeFilter((zone) =>
    Option.isSome(DateTime.zoneMakeNamed(zone))
      ? undefined
      : "Expected an IANA time zone such as Europe/Rome."
  )
).pipe(Schema.brand("IanaTimeZone"));

export type IanaTimeZone = typeof IanaTimeZone.Type;

export const DefaultWeightReminderTime = "07:00";

export const DefaultMealReminderTimes = ["10:30", "14:30", "20:00"] as const;

export const DefaultYesterdayReminderTime = "09:00";

export const DefaultQuietAfter = "22:00";

export const DefaultSnoozeMinutes = 60;

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const _enabledByDefault = Schema.Boolean.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed(true))
);

export const WeightReminderSettings = Schema.Struct({
  enabled: _enabledByDefault,
  time: LocalTime.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(DefaultWeightReminderTime))
  ),
});

export const MealReminderOverride = Schema.Struct({
  mealId: MealId,
  enabled: _enabledByDefault,
  time: Schema.NullOr(LocalTime)
    .annotate({ description: "Null uses the default time for its position." })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
});

export type MealReminderOverride = typeof MealReminderOverride.Type;

export const MealReminderSettings = Schema.Struct({
  enabled: _enabledByDefault,
  defaultTimes: Schema.Array(LocalTime)
    .annotate({
      description:
        "Reminder time for each plan meal in position order. Meals beyond this list are reminded only with an override time.",
    })
    .pipe(
      Schema.withDecodingDefaultKey(
        Effect.succeed([...DefaultMealReminderTimes])
      )
    ),
  overrides: Schema.Array(MealReminderOverride).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
});

export const YesterdayReminderSettings = Schema.Struct({
  enabled: _enabledByDefault,
  time: LocalTime.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(DefaultYesterdayReminderTime))
  ),
});

export const ReminderSettings = Schema.Struct({
  weight: WeightReminderSettings.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({}))
  ),
  meals: MealReminderSettings.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({}))
  ),
  yesterday: YesterdayReminderSettings.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed({}))
  ),
  quietAfter: Schema.NullOr(LocalTime)
    .annotate({
      description:
        "No reminder fires at or after this local time. Null disables quiet hours.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(DefaultQuietAfter))),
  snoozeMinutes: Schema.Int.check(
    Schema.isBetween({ minimum: 5, maximum: 720 })
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed(DefaultSnoozeMinutes))),
});

export type ReminderSettings = typeof ReminderSettings.Type;

export const ReminderKind = Schema.Literals([
  "weight-not-logged",
  "meal-not-logged",
  "yesterday-nothing-recorded",
]);

export type ReminderKind = typeof ReminderKind.Type;

export const ReminderKey = Schema.Struct({
  kind: ReminderKind,
  subjectDateKey: DateKey.annotate({
    description:
      "Local day the reminder is about: today for weight and meals, yesterday for nothing-recorded.",
  }),
  mealId: Schema.NullOr(MealId),
});

export type ReminderKey = typeof ReminderKey.Type;

export const ReminderDayState = Schema.Struct({
  dateKey: DateKey,
  mode: Schema.NullOr(DailyLogMode).annotate({
    description: "Null when the day has no daily log.",
  }),
  entryCount: Count,
  loggedMealIds: Schema.Array(MealId),
  weightLogged: Schema.Boolean,
});

export type ReminderDayState = typeof ReminderDayState.Type;

export const ReminderMeal = Schema.Struct({
  id: MealId,
  name: NonEmptyString,
  position: MealPosition,
});

export type ReminderMeal = typeof ReminderMeal.Type;

export const UsualMeal = Schema.Struct({
  mealId: MealId,
  itemCount: Schema.Int.check(Schema.isGreaterThan(0)),
  energyKcal: Schema.NullOr(NonNegativeNumber),
});

export type UsualMeal = typeof UsualMeal.Type;

export const LatestWeight = Schema.Struct({
  dateKey: DateKey,
  weightKilograms: BodyWeightKilograms,
});

export const ReminderInput = Schema.Struct({
  now: Schema.DateTimeUtc,
  timeZone: IanaTimeZone,
  settings: ReminderSettings,
  meals: Schema.Array(ReminderMeal),
  today: ReminderDayState,
  yesterday: ReminderDayState,
  usualMeals: Schema.Array(UsualMeal),
  latestWeight: Schema.NullOr(LatestWeight),
  sent: Schema.Array(ReminderKey),
});

export type ReminderInput = typeof ReminderInput.Type;

export const ReminderAction = Schema.Union([
  Schema.TaggedStruct("SameAsYesterday", { dateKey: DateKey, mealId: MealId }),
  Schema.TaggedStruct("MarkAsFasting", { dateKey: DateKey }),
  Schema.TaggedStruct("Later", { snoozeMinutes: Schema.Int }),
  Schema.TaggedStruct("EnterWeight", { dateKey: DateKey }),
]);

export type ReminderAction = typeof ReminderAction.Type;

export const DueReminder = Schema.Struct({
  id: NonEmptyString,
  key: ReminderKey,
  dueAt: LocalTime,
  title: NonEmptyString,
  body: NonEmptyString,
  actions: Schema.Array(ReminderAction),
});

export type DueReminder = typeof DueReminder.Type;

export const ReminderEvaluation = Schema.Struct({
  localDateKey: DateKey,
  localMinutesOfDay: Count,
  due: Schema.Array(DueReminder),
});

export type ReminderEvaluation = typeof ReminderEvaluation.Type;

export class InvalidReminderTimeZone extends Data.TaggedError(
  "InvalidReminderTimeZone"
)<{
  readonly timeZone: string;
}> {}

export class ReminderDayMismatch extends Data.TaggedError(
  "ReminderDayMismatch"
)<{
  readonly day: "today" | "yesterday";
  readonly expectedDateKey: DateKey;
  readonly receivedDateKey: DateKey;
}> {}

const _minutesOfDay = (time: LocalTime) => {
  const [hours, minutes] = time.split(":");

  return Number(hours) * 60 + Number(minutes);
};

const _kilogramsFormatter = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});

const _kcalFormatter = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 0,
});

export const reminderId = (key: ReminderKey) =>
  key.mealId === null
    ? `${key.kind}:${key.subjectDateKey}`
    : `${key.kind}:${key.subjectDateKey}:${key.mealId}`;

export const describeUsualMeal = (usual: UsualMeal) =>
  `Usually ${usual.itemCount} ${usual.itemCount === 1 ? "item" : "items"}${
    usual.energyKcal === null
      ? ""
      : ` · ${_kcalFormatter.format(usual.energyKcal)} kcal`
  }`;

export const localDayAt = Effect.fn("localDayAt")(function* ({
  now,
  timeZone,
}: {
  readonly now: DateTime.Utc;
  readonly timeZone: string;
}) {
  const zoned = yield* DateTime.setZoneNamed(now, timeZone).pipe(
    Option.match({
      onNone: () => Effect.fail(new InvalidReminderTimeZone({ timeZone })),
      onSome: Effect.succeed,
    })
  );
  const parts = DateTime.toParts(zoned);
  const localDateKey = yield* Schema.decodeEffect(DateKey)(
    [
      String(parts.year).padStart(4, "0"),
      String(parts.month).padStart(2, "0"),
      String(parts.day).padStart(2, "0"),
    ].join("-")
  );

  return {
    localDateKey,
    localMinutesOfDay: parts.hour * 60 + parts.minute,
    yesterdayDateKey: yield* shiftDateKey({ dateKey: localDateKey, days: -1 }),
  };
});

export const dueReminders = Effect.fn("dueReminders")(function* (
  input: ReminderInput
) {
  const { localDateKey, localMinutesOfDay, yesterdayDateKey } =
    yield* localDayAt({ now: input.now, timeZone: input.timeZone });

  if (input.today.dateKey !== localDateKey) {
    return yield* new ReminderDayMismatch({
      day: "today",
      expectedDateKey: localDateKey,
      receivedDateKey: input.today.dateKey,
    });
  }

  if (input.yesterday.dateKey !== yesterdayDateKey) {
    return yield* new ReminderDayMismatch({
      day: "yesterday",
      expectedDateKey: yesterdayDateKey,
      receivedDateKey: input.yesterday.dateKey,
    });
  }

  const { settings, today, yesterday } = input;
  const isQuiet =
    settings.quietAfter !== null &&
    localMinutesOfDay >= _minutesOfDay(settings.quietAfter);
  const later: ReminderAction = {
    _tag: "Later",
    snoozeMinutes: settings.snoozeMinutes,
  };
  const isOpen = ({
    key,
    time,
  }: {
    readonly key: ReminderKey;
    readonly time: LocalTime;
  }) =>
    !isQuiet &&
    localMinutesOfDay >= _minutesOfDay(time) &&
    !input.sent.some(
      (sent) =>
        sent.kind === key.kind &&
        sent.subjectDateKey === key.subjectDateKey &&
        sent.mealId === key.mealId
    );

  const weightKey: ReminderKey = {
    kind: "weight-not-logged",
    mealId: null,
    subjectDateKey: localDateKey,
  };
  const weightReminders: readonly DueReminder[] =
    settings.weight.enabled &&
    !today.weightLogged &&
    isOpen({ key: weightKey, time: settings.weight.time })
      ? [
          {
            actions: [{ _tag: "EnterWeight", dateKey: localDateKey }, later],
            body:
              input.latestWeight === null
                ? "Not logged today."
                : `${input.latestWeight.dateKey === yesterdayDateKey ? "Yesterday" : "Last"} ${_kilogramsFormatter.format(input.latestWeight.weightKilograms)} kg`,
            dueAt: settings.weight.time,
            id: reminderId(weightKey),
            key: weightKey,
            title: "Weight?",
          },
        ]
      : [];

  const yesterdayKey: ReminderKey = {
    kind: "yesterday-nothing-recorded",
    mealId: null,
    subjectDateKey: yesterdayDateKey,
  };
  const yesterdayReminders: readonly DueReminder[] =
    settings.yesterday.enabled &&
    (yesterday.mode === null ||
      (yesterday.mode === "eating" && yesterday.entryCount === 0)) &&
    isOpen({ key: yesterdayKey, time: settings.yesterday.time })
      ? [
          {
            actions: [
              { _tag: "MarkAsFasting", dateKey: yesterdayDateKey },
              later,
            ],
            body: "Fill in what you ate, or mark the day as fasting.",
            dueAt: settings.yesterday.time,
            id: reminderId(yesterdayKey),
            key: yesterdayKey,
            title: "Nothing recorded yesterday.",
          },
        ]
      : [];

  const mealReminders: readonly DueReminder[] =
    !settings.meals.enabled ||
    today.mode === "fasting" ||
    today.mode === "not-recorded"
      ? []
      : [...input.meals]
          .sort((left, right) => left.position - right.position)
          .flatMap((meal, index): readonly DueReminder[] => {
            const override = settings.meals.overrides.find(
              (candidate) => candidate.mealId === meal.id
            );
            const time =
              override?.time ?? settings.meals.defaultTimes[index] ?? null;
            const key: ReminderKey = {
              kind: "meal-not-logged",
              mealId: meal.id,
              subjectDateKey: localDateKey,
            };

            if (
              time === null ||
              override?.enabled === false ||
              today.loggedMealIds.includes(meal.id) ||
              !isOpen({ key, time })
            ) {
              return [];
            }

            const usual = input.usualMeals.find(
              (candidate) => candidate.mealId === meal.id
            );
            const actions: readonly ReminderAction[] = [
              ...(yesterday.mode === "eating" &&
              yesterday.loggedMealIds.includes(meal.id)
                ? [
                    {
                      _tag: "SameAsYesterday",
                      dateKey: localDateKey,
                      mealId: meal.id,
                    } as const,
                  ]
                : []),
              ...(today.entryCount === 0
                ? [{ _tag: "MarkAsFasting", dateKey: localDateKey } as const]
                : []),
              later,
            ];

            return [
              {
                actions,
                body:
                  usual === undefined
                    ? "Add it now, or repeat a meal you had before."
                    : describeUsualMeal(usual),
                dueAt: time,
                id: reminderId(key),
                key,
                title: `${meal.name} isn't logged yet.`,
              },
            ];
          });

  return {
    due: [...yesterdayReminders, ...weightReminders, ...mealReminders].sort(
      (left, right) => _minutesOfDay(left.dueAt) - _minutesOfDay(right.dueAt)
    ),
    localDateKey,
    localMinutesOfDay,
  } satisfies ReminderEvaluation;
});
