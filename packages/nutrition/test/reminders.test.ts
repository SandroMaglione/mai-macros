import { Effect, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Reminders } from "../src/index.ts";

type DayInput = typeof Reminders.ReminderDayState.Encoded;

type EvaluateInput = {
  readonly now: string;
  readonly timeZone: string;
  readonly today: DayInput;
  readonly yesterday: DayInput;
  readonly settings?: typeof Reminders.ReminderSettings.Encoded;
  readonly sent?: readonly (typeof Reminders.ReminderKey.Encoded)[];
  readonly usualMeals?: readonly (typeof Reminders.UsualMeal.Encoded)[];
  readonly latestWeight?: typeof Reminders.LatestWeight.Encoded | null;
};

const meals = [
  { id: "dinner", name: "Dinner", position: 2 },
  { id: "breakfast", name: "Breakfast", position: 0 },
  { id: "lunch", name: "Lunch", position: 1 },
];

const _day = ({
  dateKey,
  entryCount = 0,
  loggedMealIds = [],
  mode = "eating",
  weightLogged = false,
}: {
  readonly dateKey: string;
  readonly entryCount?: number;
  readonly loggedMealIds?: readonly string[];
  readonly mode?: "eating" | "fasting" | "not-recorded" | null;
  readonly weightLogged?: boolean;
}): DayInput => ({
  dateKey,
  entryCount,
  loggedMealIds,
  mode,
  weightLogged,
});

const evaluateEffect = Effect.fn("evaluate")(function* (input: EvaluateInput) {
  const now = yield* Schema.decodeEffect(Schema.DateTimeUtcFromString)(
    input.now
  );
  const decoded = yield* Schema.decodeEffect(Reminders.ReminderInput)({
    latestWeight: input.latestWeight ?? null,
    meals,
    now,
    sent: input.sent ?? [],
    settings: input.settings ?? {},
    timeZone: input.timeZone,
    today: input.today,
    usualMeals: input.usualMeals ?? [],
    yesterday: input.yesterday,
  });

  const evaluation = yield* Reminders.dueReminders(decoded);

  return yield* Schema.encodeEffect(Reminders.ReminderEvaluation)(evaluation);
});

const _evaluate = (input: EvaluateInput) =>
  Effect.runPromise(evaluateEffect(input));

const _ids = (evaluation: {
  readonly due: readonly { readonly id: string }[];
}) => evaluation.due.map((reminder) => reminder.id);

const _atLocal = ({
  dateKey,
  yesterdayDateKey,
}: {
  readonly dateKey: string;
  readonly yesterdayDateKey: string;
}) => ({
  today: _day({ dateKey }),
  yesterday: _day({
    dateKey: yesterdayDateKey,
    entryCount: 8,
    loggedMealIds: ["breakfast", "lunch", "dinner"],
  }),
});

describe("ReminderSettings", () => {
  it("decodes sensible defaults from an empty object", async () => {
    const settings = await Effect.runPromise(
      Schema.decodeEffect(Reminders.ReminderSettings)({}).pipe(
        Effect.flatMap(Schema.encodeEffect(Reminders.ReminderSettings))
      )
    );

    assert.deepEqual(settings, {
      meals: {
        defaultTimes: ["10:30", "14:30", "20:00"],
        enabled: true,
        overrides: [],
      },
      quietAfter: "22:00",
      snoozeMinutes: 60,
      weight: { enabled: true, time: "07:00" },
      yesterday: { enabled: true, time: "09:00" },
    });
  });

  it("rejects malformed times and unknown time zones", async () => {
    const badTime = await Effect.runPromise(
      Schema.decodeEffect(Reminders.ReminderSettings)({
        weight: { time: "7:00" },
      }).pipe(Effect.flip)
    );
    const badZone = await Effect.runPromise(
      Schema.decodeEffect(Reminders.IanaTimeZone)("Mars/Olympus").pipe(
        Effect.flip
      )
    );

    assert.equal(badTime._tag, "SchemaError");
    assert.equal(badZone._tag, "SchemaError");
  });
});

describe("dueReminders", () => {
  it("returns the evening dinner reminder with what is usual and the matching quick actions", async () => {
    const evaluation = await _evaluate({
      latestWeight: { dateKey: "2026-12-12", weightKilograms: 74.3 },
      now: "2026-12-13T19:02:00Z",
      timeZone: "Europe/Rome",
      today: _day({
        dateKey: "2026-12-13",
        entryCount: 12,
        loggedMealIds: ["breakfast", "lunch"],
      }),
      usualMeals: [{ energyKcal: 520, itemCount: 3, mealId: "dinner" }],
      yesterday: _day({
        dateKey: "2026-12-12",
        entryCount: 9,
        loggedMealIds: ["breakfast", "lunch", "dinner"],
      }),
    });

    assert.equal(evaluation.localDateKey, "2026-12-13");
    assert.equal(evaluation.localMinutesOfDay, 20 * 60 + 2);
    assert.deepEqual(evaluation.due, [
      {
        actions: [
          { _tag: "EnterWeight", dateKey: "2026-12-13" },
          { _tag: "Later", snoozeMinutes: 60 },
        ],
        body: "Yesterday 74.3 kg",
        dueAt: "07:00",
        id: "weight-not-logged:2026-12-13",
        key: {
          kind: "weight-not-logged",
          mealId: null,
          subjectDateKey: "2026-12-13",
        },
        title: "Weight?",
      },
      {
        actions: [
          { _tag: "SameAsYesterday", dateKey: "2026-12-13", mealId: "dinner" },
          { _tag: "Later", snoozeMinutes: 60 },
        ],
        body: "Usually 3 items · 520 kcal",
        dueAt: "20:00",
        id: "meal-not-logged:2026-12-13:dinner",
        key: {
          kind: "meal-not-logged",
          mealId: "dinner",
          subjectDateKey: "2026-12-13",
        },
        title: "Dinner isn't logged yet.",
      },
    ]);
  });

  it("never fires for something already logged", async () => {
    const evaluation = await _evaluate({
      now: "2026-12-13T20:30:00Z",
      timeZone: "UTC",
      today: _day({
        dateKey: "2026-12-13",
        entryCount: 10,
        loggedMealIds: ["breakfast", "lunch", "dinner"],
        weightLogged: true,
      }),
      yesterday: _day({ dateKey: "2026-12-12", entryCount: 4 }),
    });

    assert.deepEqual(evaluation.due, []);
  });

  it("fires at most once per kind and meal per local day", async () => {
    const input = {
      now: "2026-12-13T21:00:00Z",
      timeZone: "UTC",
      ..._atLocal({ dateKey: "2026-12-13", yesterdayDateKey: "2026-12-12" }),
    };
    const first = await _evaluate(input);
    const second = await _evaluate({
      ...input,
      sent: first.due.map((reminder) => reminder.key),
    });
    const nextDay = await _evaluate({
      ..._atLocal({ dateKey: "2026-12-14", yesterdayDateKey: "2026-12-13" }),
      now: "2026-12-14T21:00:00Z",
      sent: first.due.map((reminder) => reminder.key),
      timeZone: "UTC",
    });

    assert.deepEqual(_ids(first), [
      "weight-not-logged:2026-12-13",
      "meal-not-logged:2026-12-13:breakfast",
      "meal-not-logged:2026-12-13:lunch",
      "meal-not-logged:2026-12-13:dinner",
    ]);
    assert.deepEqual(second.due, []);
    assert.deepEqual(_ids(nextDay), [
      "weight-not-logged:2026-12-14",
      "meal-not-logged:2026-12-14:breakfast",
      "meal-not-logged:2026-12-14:lunch",
      "meal-not-logged:2026-12-14:dinner",
    ]);
  });

  it("offers mark as fasting only while nothing is logged today", async () => {
    const empty = await _evaluate({
      now: "2026-12-13T11:00:00Z",
      timeZone: "UTC",
      today: _day({ dateKey: "2026-12-13", weightLogged: true }),
      yesterday: _day({ dateKey: "2026-12-12", entryCount: 2 }),
    });

    assert.deepEqual(empty.due[0]?.actions, [
      { _tag: "MarkAsFasting", dateKey: "2026-12-13" },
      { _tag: "Later", snoozeMinutes: 60 },
    ]);
    assert.equal(
      empty.due[0]?.body,
      "Add it now, or repeat a meal you had before."
    );
  });

  it("does not send meal reminders on a fasting or not-recorded day, but still asks for weight", async () => {
    const fasting = await _evaluate({
      now: "2026-12-13T21:00:00Z",
      timeZone: "UTC",
      today: _day({ dateKey: "2026-12-13", mode: "fasting" }),
      yesterday: _day({ dateKey: "2026-12-12", entryCount: 3 }),
    });
    const notRecorded = await _evaluate({
      now: "2026-12-13T21:00:00Z",
      timeZone: "UTC",
      today: _day({ dateKey: "2026-12-13", mode: "not-recorded" }),
      yesterday: _day({ dateKey: "2026-12-12", entryCount: 3 }),
    });

    assert.deepEqual(_ids(fasting), ["weight-not-logged:2026-12-13"]);
    assert.deepEqual(_ids(notRecorded), ["weight-not-logged:2026-12-13"]);
  });

  it("reminds about yesterday only when it was left with nothing recorded", async () => {
    const evaluateYesterday = (yesterday: DayInput) =>
      _evaluate({
        now: "2026-12-13T09:15:00Z",
        timeZone: "UTC",
        today: _day({ dateKey: "2026-12-13", weightLogged: true }),
        yesterday,
      });
    const absent = await evaluateYesterday(
      _day({ dateKey: "2026-12-12", mode: null })
    );
    const emptyEating = await evaluateYesterday(
      _day({ dateKey: "2026-12-12", mode: "eating" })
    );
    const fasting = await evaluateYesterday(
      _day({ dateKey: "2026-12-12", mode: "fasting" })
    );
    const notRecorded = await evaluateYesterday(
      _day({ dateKey: "2026-12-12", mode: "not-recorded" })
    );
    const logged = await evaluateYesterday(
      _day({ dateKey: "2026-12-12", entryCount: 1 })
    );

    assert.deepEqual(absent.due, [
      {
        actions: [
          { _tag: "MarkAsFasting", dateKey: "2026-12-12" },
          { _tag: "Later", snoozeMinutes: 60 },
        ],
        body: "Fill in what you ate, or mark the day as fasting.",
        dueAt: "09:00",
        id: "yesterday-nothing-recorded:2026-12-12",
        key: {
          kind: "yesterday-nothing-recorded",
          mealId: null,
          subjectDateKey: "2026-12-12",
        },
        title: "Nothing recorded yesterday.",
      },
    ]);
    assert.deepEqual(_ids(emptyEating), [
      "yesterday-nothing-recorded:2026-12-12",
    ]);
    assert.deepEqual(fasting.due, []);
    assert.deepEqual(notRecorded.due, []);
    assert.deepEqual(logged.due, []);
  });

  it("waits for each configured time and respects enable flags, overrides and quiet hours", async () => {
    const settings: typeof Reminders.ReminderSettings.Encoded = {
      meals: {
        overrides: [
          { enabled: false, mealId: "lunch" },
          { mealId: "dinner", time: "21:15" },
        ],
      },
      quietAfter: "22:30",
      yesterday: { enabled: false },
    };
    const at = (now: string) =>
      _evaluate({
        now,
        settings,
        timeZone: "UTC",
        today: _day({ dateKey: "2026-12-13" }),
        yesterday: _day({ dateKey: "2026-12-12", mode: null }),
      });

    assert.deepEqual(_ids(await at("2026-12-13T06:59:00Z")), []);
    assert.deepEqual(_ids(await at("2026-12-13T07:00:00Z")), [
      "weight-not-logged:2026-12-13",
    ]);
    assert.deepEqual(_ids(await at("2026-12-13T21:14:00Z")), [
      "weight-not-logged:2026-12-13",
      "meal-not-logged:2026-12-13:breakfast",
    ]);
    assert.deepEqual(_ids(await at("2026-12-13T21:15:00Z")), [
      "weight-not-logged:2026-12-13",
      "meal-not-logged:2026-12-13:breakfast",
      "meal-not-logged:2026-12-13:dinner",
    ]);
    assert.deepEqual(_ids(await at("2026-12-13T22:30:00Z")), []);
  });

  it("only reminds meals beyond the default times when they have an override time", async () => {
    const evaluation = await Effect.runPromise(
      Effect.gen(function* () {
        const now = yield* Schema.decodeEffect(Schema.DateTimeUtcFromString)(
          "2026-12-13T21:30:00Z"
        );
        const input = yield* Schema.decodeEffect(Reminders.ReminderInput)({
          latestWeight: null,
          meals: [
            ...meals,
            { id: "snack", name: "Snack", position: 3 },
            { id: "late", name: "Late snack", position: 4 },
          ],
          now,
          sent: [],
          settings: {
            meals: {
              overrides: [{ mealId: "late", time: "21:00" }],
            },
            weight: { enabled: false },
          },
          timeZone: "UTC",
          today: _day({
            dateKey: "2026-12-13",
            entryCount: 6,
            loggedMealIds: ["breakfast", "lunch", "dinner"],
          }),
          usualMeals: [],
          yesterday: _day({ dateKey: "2026-12-12", entryCount: 1 }),
        });

        return yield* Reminders.dueReminders(input);
      })
    );

    assert.deepEqual(_ids(evaluation), ["meal-not-logged:2026-12-13:late"]);
  });

  it("uses local wall-clock time across the spring-forward gap", async () => {
    const settings = {
      weight: { time: "01:30" },
      yesterday: { enabled: false },
    };
    const before = await _evaluate({
      ..._atLocal({ dateKey: "2026-03-29", yesterdayDateKey: "2026-03-28" }),
      now: "2026-03-29T00:59:00Z",
      settings,
      timeZone: "Europe/London",
    });
    const after = await _evaluate({
      ..._atLocal({ dateKey: "2026-03-29", yesterdayDateKey: "2026-03-28" }),
      now: "2026-03-29T01:00:00Z",
      settings,
      timeZone: "Europe/London",
    });

    assert.equal(before.localMinutesOfDay, 59);
    assert.deepEqual(before.due, []);
    assert.equal(after.localMinutesOfDay, 2 * 60);
    assert.deepEqual(_ids(after), ["weight-not-logged:2026-03-29"]);
  });

  it("does not repeat a reminder when the fall-back hour happens twice", async () => {
    const settings = {
      weight: { time: "01:30" },
      yesterday: { enabled: false },
    };
    const firstPass = await _evaluate({
      ..._atLocal({ dateKey: "2026-10-25", yesterdayDateKey: "2026-10-24" }),
      now: "2026-10-25T00:30:00Z",
      settings,
      timeZone: "Europe/London",
    });
    const secondPass = await _evaluate({
      ..._atLocal({ dateKey: "2026-10-25", yesterdayDateKey: "2026-10-24" }),
      now: "2026-10-25T01:30:00Z",
      sent: firstPass.due.map((reminder) => reminder.key),
      settings,
      timeZone: "Europe/London",
    });

    assert.equal(firstPass.localMinutesOfDay, 90);
    assert.deepEqual(_ids(firstPass), ["weight-not-logged:2026-10-25"]);
    assert.equal(secondPass.localMinutesOfDay, 90);
    assert.equal(secondPass.localDateKey, "2026-10-25");
    assert.deepEqual(secondPass.due, []);
  });

  it("keeps the local day right on a daylight-saving change in New York", async () => {
    const evaluation = await _evaluate({
      ..._atLocal({ dateKey: "2026-03-08", yesterdayDateKey: "2026-03-07" }),
      now: "2026-03-08T07:30:00Z",
      settings: { weight: { time: "03:00" }, yesterday: { enabled: false } },
      timeZone: "America/New_York",
    });

    assert.equal(evaluation.localDateKey, "2026-03-08");
    assert.equal(evaluation.localMinutesOfDay, 3 * 60 + 30);
    assert.deepEqual(_ids(evaluation), ["weight-not-logged:2026-03-08"]);
  });

  it("puts the same instant on different local days at UTC+13 and UTC-11", async () => {
    const now = "2026-12-13T07:30:00Z";
    const settings = {
      meals: { enabled: false },
      weight: { enabled: false },
      yesterday: { enabled: false },
    };
    const tonga = await _evaluate({
      ..._atLocal({ dateKey: "2026-12-13", yesterdayDateKey: "2026-12-12" }),
      now,
      settings: { ...settings, meals: { enabled: true } },
      timeZone: "Pacific/Tongatapu",
    });
    const auckland = await _evaluate({
      ..._atLocal({ dateKey: "2026-12-13", yesterdayDateKey: "2026-12-12" }),
      now,
      settings,
      timeZone: "Pacific/Auckland",
    });
    const pagoPago = await _evaluate({
      ..._atLocal({ dateKey: "2026-12-12", yesterdayDateKey: "2026-12-11" }),
      now,
      settings: { ...settings, meals: { enabled: true } },
      timeZone: "Pacific/Pago_Pago",
    });

    assert.equal(tonga.localDateKey, "2026-12-13");
    assert.equal(tonga.localMinutesOfDay, 20 * 60 + 30);
    assert.equal(auckland.localDateKey, "2026-12-13");
    assert.equal(auckland.localMinutesOfDay, 20 * 60 + 30);
    assert.equal(pagoPago.localDateKey, "2026-12-12");
    assert.equal(pagoPago.localMinutesOfDay, 20 * 60 + 30);
    assert.include(_ids(tonga), "meal-not-logged:2026-12-13:dinner");
    assert.include(_ids(pagoPago), "meal-not-logged:2026-12-12:dinner");
  });

  it("starts a new local day at local midnight at UTC+13", async () => {
    const settings = { quietAfter: null, yesterday: { time: "00:00" } };
    const beforeMidnight = await _evaluate({
      now: "2026-12-13T10:59:00Z",
      settings,
      timeZone: "Pacific/Tongatapu",
      today: _day({
        dateKey: "2026-12-13",
        weightLogged: true,
        mode: "fasting",
      }),
      yesterday: _day({ dateKey: "2026-12-12", entryCount: 3 }),
    });
    const afterMidnight = await _evaluate({
      now: "2026-12-13T11:00:00Z",
      settings,
      timeZone: "Pacific/Tongatapu",
      today: _day({ dateKey: "2026-12-14", mode: null }),
      yesterday: _day({ dateKey: "2026-12-13", mode: null }),
    });

    assert.equal(beforeMidnight.localDateKey, "2026-12-13");
    assert.deepEqual(beforeMidnight.due, []);
    assert.equal(afterMidnight.localDateKey, "2026-12-14");
    assert.equal(afterMidnight.localMinutesOfDay, 0);
    assert.deepEqual(_ids(afterMidnight), [
      "yesterday-nothing-recorded:2026-12-13",
    ]);
  });

  it("fails with a typed error when the logging state is for the wrong local day", async () => {
    const error = await Effect.runPromise(
      evaluateEffect({
        now: "2026-12-13T07:30:00Z",
        timeZone: "Pacific/Pago_Pago",
        today: _day({ dateKey: "2026-12-13" }),
        yesterday: _day({ dateKey: "2026-12-12" }),
      }).pipe(Effect.flip)
    );

    assert.deepEqual(
      error._tag === "ReminderDayMismatch"
        ? [error.day, error.expectedDateKey, error.receivedDateKey]
        : [error._tag],
      ["today", "2026-12-12", "2026-12-13"]
    );
  });

  it("describes a usual meal without energy when it is unknown", async () => {
    const usual = await Effect.runPromise(
      Schema.decodeEffect(Reminders.UsualMeal)({
        energyKcal: null,
        itemCount: 1,
        mealId: "breakfast",
      })
    );

    assert.equal(Reminders.describeUsualMeal(usual), "Usually 1 item");
  });
});
