import { Effect, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { Domain, PeriodSummary, Utils } from "../src/index.ts";
import {
  type DaySpec,
  loadPeriod,
  makeStores,
  planDay,
  planEnergyKcal,
  type WeightSpec,
} from "./period-fixture.ts";

const today = "2026-12-13";

const summarize = Effect.fn("summarize")(function* ({
  days,
  endDateKey,
  startDateKey,
  todayDateKey,
  weights,
}: {
  readonly days: readonly DaySpec[];
  readonly endDateKey: string;
  readonly startDateKey: string;
  readonly todayDateKey: string;
  readonly weights: readonly WeightSpec[];
}) {
  const period = {
    endDateKey: yield* Schema.decodeEffect(Domain.DateKey)(endDateKey),
    startDateKey: yield* Schema.decodeEffect(Domain.DateKey)(startDateKey),
  };
  const weightRange = yield* PeriodSummary.weightReportRangeForPeriod(period);
  const stores = yield* makeStores({ days, weights });
  const { nutrition, weight } = yield* loadPeriod({
    endDateKey,
    startDateKey,
    stores,
    weightStartDateKey: weightRange.startDateKey,
  });

  return yield* PeriodSummary.summarizeNutritionPeriod({
    nutrition,
    todayDateKey: yield* Schema.decodeEffect(Domain.DateKey)(todayDateKey),
    weight,
  });
});

const _dateKeys = ({
  endDateKey,
  startDateKey,
}: {
  readonly endDateKey: string;
  readonly startDateKey: string;
}) => Effect.runSync(Utils.dateKeysInRange({ endDateKey, startDateKey }));

const _linearWeights = ({
  endDateKey,
  everyDays,
  kilogramsPerDay,
  startDateKey,
  startKilograms,
}: {
  readonly endDateKey: string;
  readonly everyDays: number;
  readonly kilogramsPerDay: number;
  readonly startDateKey: string;
  readonly startKilograms: number;
}): readonly WeightSpec[] =>
  _dateKeys({ endDateKey, startDateKey }).flatMap((dateKey, index) =>
    index % everyDays === 0
      ? [{ dateKey, weightKilograms: startKilograms + kilogramsPerDay * index }]
      : []
  );

const thirtyDayStart = "2026-11-14";

const thirtyDayWeights = _linearWeights({
  endDateKey: today,
  everyDays: 1,
  kilogramsPerDay: -0.05,
  startDateKey: "2026-10-31",
  startKilograms: 80,
});

const _loggedDays = ({
  endDateKey,
  multiplier,
  startDateKey,
}: {
  readonly endDateKey: string;
  readonly multiplier: number;
  readonly startDateKey: string;
}) =>
  _dateKeys({ endDateKey, startDateKey }).map((dateKey) =>
    planDay({ dateKey, multiplier })
  );

const _encoded = (summary: PeriodSummary.PeriodSummary) =>
  Effect.runSync(Schema.encodeEffect(PeriodSummary.PeriodSummary)(summary));

const _refusalTags = (summary: PeriodSummary.PeriodSummary) =>
  summary.maintenance._tag === "MaintenanceEstimateUnavailable"
    ? summary.maintenance.reasons.map((reason) => reason._tag)
    : [];

describe("summarizeNutritionPeriod", () => {
  it("accounts for every day of a week and averages only complete past days", async () => {
    const butter = {
      accuracy: "measured",
      food: "butter",
      kind: "catalog",
      mealId: "dinner",
      multiplier: 1,
    } as const;
    const withButter = (dateKey: string): DaySpec => {
      const day = planDay({ dateKey, multiplier: 1 });

      return { ...day, entries: [...day.entries, butter] };
    };
    const summary = await Effect.runPromise(
      summarize({
        days: [
          planDay({ dateKey: "2026-12-07", multiplier: 1 }),
          withButter("2026-12-08"),
          withButter("2026-12-09"),
          { dateKey: "2026-12-10", entries: [], mode: "eating" },
          withButter("2026-12-11"),
          planDay({ dateKey: "2026-12-12", multiplier: 1.02 }),
          planDay({ dateKey: today, multiplier: 0.5 }),
        ],
        endDateKey: today,
        startDateKey: "2026-12-07",
        todayDateKey: today,
        weights: [],
      })
    );

    assert.deepEqual(summary.dayAccounting, {
      absentDayCount: 0,
      calendarDayCount: 7,
      countedDayCount: 5,
      daysWithEntries: 6,
      eatingDayCount: 6,
      eatingWithoutEntriesDayCount: 1,
      elapsedDayCount: 7,
      fastingDayCount: 0,
      futureDayCount: 0,
      includesToday: true,
      lastDayInProgress: true,
      loggedDayCount: 6,
      notRecordedDayCount: 0,
      pastDayCount: 6,
    });

    const energy = summary.nutrients.energyKcal;

    assert.equal(energy.dayCount, 5);
    assert.closeTo(energy.average ?? 0, (planEnergyKcal * 5.02) / 5, 1e-9);
    assert.equal(energy.averageTarget, planEnergyKcal);
    assert.equal(energy.onTargetDayCount, 5);
    assert.equal(energy.evaluatedDayCount, 5);
    assert.equal(energy.estimatedShare, 0);
    assert.equal(energy.semantics, "minimum");

    assert.deepEqual(_encoded(summary).needsAttention.unrecordedDays, [
      { dateKey: "2026-12-10", state: "eating-without-entries" },
    ]);

    const saturatedFat = summary.needsAttention.repeatedOffTarget.find(
      (item) => item.nutrientName === "saturatedFatGrams"
    );

    assert.equal(saturatedFat?.semantics, "maximum");
    assert.deepEqual(
      saturatedFat?.days.map((day) => [day.dateKey, day.status, day.value]),
      [
        ["2026-12-08", "above", 25],
        ["2026-12-09", "above", 25],
        ["2026-12-11", "above", 25],
      ]
    );
    assert.isUndefined(
      summary.needsAttention.repeatedOffTarget.find(
        (item) => item.nutrientName === "energyKcal"
      )
    );

    const energySeries = summary.days.map((day) => [
      day.dateKey,
      day.nutrients.energyKcal.status,
      day.isInProgress,
    ]);

    assert.deepEqual(energySeries, [
      ["2026-12-07", "on-target", false],
      ["2026-12-08", "on-target", false],
      ["2026-12-09", "on-target", false],
      ["2026-12-10", "not-counted", false],
      ["2026-12-11", "on-target", false],
      ["2026-12-12", "on-target", false],
      [today, "in-progress", true],
    ]);
    assert.equal(summary.days[3]?.nutrients.energyKcal.value, null);
    assert.equal(
      summary.days[6]?.nutrients.energyKcal.value,
      planEnergyKcal / 2
    );
    assert.equal(summary.days[6]?.nutrients.energyKcal.target, planEnergyKcal);
    assert.equal(summary.days[0]?.nutrients.sugarGrams.status, "no-target");
  });

  it("separates absent, fasting, not-recorded and future days and never averages them as zero", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: [
          { dateKey: "2026-12-10", entries: [], mode: "fasting" },
          {
            dateKey: "2026-12-11",
            entries: [
              {
                accuracy: "measured",
                food: "base",
                kind: "catalog",
                mealId: "lunch",
                multiplier: 1,
              },
            ],
            mode: "not-recorded",
          },
        ],
        endDateKey: "2026-12-16",
        startDateKey: "2026-12-10",
        todayDateKey: today,
        weights: [],
      })
    );

    assert.deepEqual(summary.dayAccounting, {
      absentDayCount: 2,
      calendarDayCount: 7,
      countedDayCount: 0,
      daysWithEntries: 1,
      eatingDayCount: 0,
      eatingWithoutEntriesDayCount: 0,
      elapsedDayCount: 4,
      fastingDayCount: 1,
      futureDayCount: 3,
      includesToday: true,
      lastDayInProgress: false,
      loggedDayCount: 1,
      notRecordedDayCount: 1,
      pastDayCount: 3,
    });
    assert.equal(summary.nutrients.energyKcal.average, null);
    assert.equal(summary.nutrients.energyKcal.dayCount, 0);
    assert.equal(summary.nutrients.energyKcal.estimatedShare, null);
    assert.deepEqual(_encoded(summary).needsAttention.unrecordedDays, [
      { dateKey: "2026-12-12", state: "absent" },
    ]);
    assert.deepEqual(
      summary.days.map((day) => [day.state, day.timing]),
      [
        ["fasting", "past"],
        ["not-recorded", "past"],
        ["absent", "past"],
        ["absent", "today"],
        ["absent", "future"],
        ["absent", "future"],
        ["absent", "future"],
      ]
    );
    assert.equal(summary.days[1]?.nutrients.energyKcal.status, "not-counted");
  });

  it("keeps estimated values in averages with their share and leaves out days with unknown values", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: [
          {
            dateKey: "2026-12-10",
            entries: [
              {
                accuracy: "measured",
                food: "base",
                kind: "catalog",
                mealId: "lunch",
                multiplier: 1,
              },
              {
                energy: { _tag: "Estimated", value: 500 },
                kind: "one-off",
                mealId: "dinner",
              },
            ],
            mode: "eating",
          },
          {
            dateKey: "2026-12-11",
            entries: [
              {
                accuracy: "measured",
                food: "base",
                kind: "catalog",
                mealId: "lunch",
                multiplier: 1,
              },
              {
                energy: { _tag: "Unknown" },
                kind: "one-off",
                mealId: "dinner",
              },
            ],
            mode: "eating",
          },
          {
            dateKey: "2026-12-12",
            entries: [
              {
                accuracy: "estimated",
                food: "base",
                kind: "catalog",
                mealId: "lunch",
                multiplier: 1,
              },
            ],
            mode: "eating",
          },
        ],
        endDateKey: "2026-12-12",
        startDateKey: "2026-12-10",
        todayDateKey: today,
        weights: [],
      })
    );
    const energy = summary.nutrients.energyKcal;

    assert.equal(summary.dayAccounting.countedDayCount, 3);
    assert.equal(energy.dayCount, 2);
    assert.equal(energy.incompleteDayCount, 1);
    assert.equal(energy.average, (planEnergyKcal + 500 + planEnergyKcal) / 2);
    assert.closeTo(
      energy.estimatedShare ?? 0,
      (500 + planEnergyKcal) / (2 * planEnergyKcal + 500),
      1e-9
    );
    assert.equal(summary.nutrients.proteinGrams.dayCount, 1);
    assert.equal(summary.nutrients.proteinGrams.incompleteDayCount, 2);
    assert.deepEqual(summary.days[1]?.nutrients.energyKcal, {
      estimatedValue: 0,
      status: "incomplete",
      target: planEnergyKcal,
      unknownEntryCount: 1,
      value: planEnergyKcal,
    });
    assert.equal(summary.days[0]?.nutrients.energyKcal.estimatedValue, 500);
    assert.equal(summary.days[0]?.nutrients.energyKcal.status, "above");
  });

  it("reads the weight trend at the start and end of the period from the existing smoothed trend", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: _loggedDays({
          endDateKey: today,
          multiplier: 2000 / planEnergyKcal,
          startDateKey: thirtyDayStart,
        }),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );

    assert.equal(summary.weight.start?.dateKey, thirtyDayStart);
    assert.equal(summary.weight.end?.dateKey, today);
    assert.equal(summary.weight.spanDays, 29);
    assert.equal(summary.weight.weighInCount, 30);
    assert.equal(summary.weight.excludedOutlierCount, 0);
    assert.equal(summary.weight.weighIns.length, 30);
    assert.equal(summary.weight.weighIns[0]?.dateKey, thirtyDayStart);
    assert.equal(summary.weight.weighIns[0]?.weightKilograms, 80 - 0.05 * 14);
    assert.deepEqual(
      summary.weight.trendPoints.map((point) => point.dateKey),
      _dateKeys({ endDateKey: today, startDateKey: thirtyDayStart })
    );
    assert.deepEqual(
      summary.weight.trendPoints.at(-1),
      summary.weight.end ?? undefined
    );
    assert.closeTo(
      summary.weight.changeKilograms ?? 0,
      (summary.weight.end?.weightKilograms ?? 0) -
        (summary.weight.start?.weightKilograms ?? 0),
      1e-12
    );
    assert.isBelow(summary.weight.changeKilograms ?? 0, -1.2);
    assert.isAbove(summary.weight.changeKilograms ?? 0, -1.45);
  });

  it("estimates maintenance from average intake and the weight trend change", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: _loggedDays({
          endDateKey: today,
          multiplier: 2000 / planEnergyKcal,
          startDateKey: thirtyDayStart,
        }),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );

    assert.equal(summary.maintenance._tag, "MaintenanceEstimateAvailable");

    if (summary.maintenance._tag !== "MaintenanceEstimateAvailable") {
      return;
    }

    const estimate = summary.maintenance;
    const change = summary.weight.changeKilograms ?? 0;

    assert.equal(estimate.intakeDayCount, 29);
    assert.closeTo(estimate.averageIntakeKcal, 2000, 1e-9);
    assert.equal(estimate.energyPerKilogramKcal, 7700);
    assert.equal(estimate.weightSpanDays, 29);
    assert.closeTo(
      estimate.maintenanceKcalPerDay,
      2000 - (change * 7700) / 29,
      1e-9
    );
    assert.isAbove(estimate.maintenanceKcalPerDay, 2300);
    assert.isBelow(estimate.maintenanceKcalPerDay, 2385);
  });

  it("counts fasting days as eaten energy in the maintenance estimate", async () => {
    const days = _loggedDays({
      endDateKey: today,
      multiplier: 2900 / planEnergyKcal,
      startDateKey: thirtyDayStart,
    }).map((day, index): DaySpec =>
      index % 10 === 0
        ? { dateKey: day.dateKey, entries: [], mode: "fasting" }
        : day
    );
    const summary = await Effect.runPromise(
      summarize({
        days,
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );

    assert.equal(summary.nutrients.energyKcal.average, 2900);
    assert.equal(summary.maintenance._tag, "MaintenanceEstimateAvailable");

    if (summary.maintenance._tag !== "MaintenanceEstimateAvailable") {
      return;
    }

    assert.equal(summary.maintenance.intakeDayCount, 29);
    assert.closeTo(
      summary.maintenance.averageIntakeKcal,
      (2900 * 26) / 29,
      1e-9
    );
  });

  it("refuses a maintenance estimate over a week and names every failed condition", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: _loggedDays({
          endDateKey: today,
          multiplier: 1,
          startDateKey: "2026-12-07",
        }),
        endDateKey: today,
        startDateKey: "2026-12-07",
        todayDateKey: today,
        weights: _linearWeights({
          endDateKey: today,
          everyDays: 1,
          kilogramsPerDay: -0.05,
          startDateKey: "2026-12-07",
          startKilograms: 80,
        }),
      })
    );

    assert.deepEqual(summary.maintenance, {
      _tag: "MaintenanceEstimateUnavailable",
      reasons: [
        { _tag: "WeightSpanTooShort", minimumSpanDays: 14, spanDays: 6 },
        {
          _tag: "TooFewCountedDays",
          countedDayCount: 6,
          minimumCountedDays: 10,
          pastDayCount: 6,
        },
      ],
    });
  });

  it("refuses when too few days are counted", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: _loggedDays({
          endDateKey: today,
          multiplier: 1,
          startDateKey: thirtyDayStart,
        }).filter((_day, index) => index % 2 === 0),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );

    assert.deepEqual(summary.maintenance, {
      _tag: "MaintenanceEstimateUnavailable",
      reasons: [
        {
          _tag: "TooFewCountedDays",
          countedDayCount: 15,
          minimumCountedDays: 21,
          pastDayCount: 29,
        },
      ],
    });
  });

  it("refuses when there are too few weigh-ins for the span", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: _loggedDays({
          endDateKey: today,
          multiplier: 1,
          startDateKey: thirtyDayStart,
        }),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: _linearWeights({
          endDateKey: today,
          everyDays: 7,
          kilogramsPerDay: -0.05,
          startDateKey: "2026-10-31",
          startKilograms: 80,
        }),
      })
    );

    assert.deepEqual(_refusalTags(summary), ["TooFewWeighIns"]);
    assert.deepEqual(
      summary.maintenance._tag === "MaintenanceEstimateUnavailable"
        ? summary.maintenance.reasons[0]
        : null,
      { _tag: "TooFewWeighIns", minimumWeighIns: 8, weighInCount: 5 }
    );
  });

  it("refuses when too much of the intake is estimated, but accepts the threshold itself", async () => {
    const mixedDays = ({
      estimatedMultiplier,
      measuredMultiplier,
    }: {
      readonly estimatedMultiplier: number;
      readonly measuredMultiplier: number;
    }) =>
      _dateKeys({ endDateKey: today, startDateKey: thirtyDayStart }).map(
        (dateKey): DaySpec => ({
          dateKey,
          entries: [
            {
              accuracy: "measured",
              food: "base",
              kind: "catalog",
              mealId: "lunch",
              multiplier: measuredMultiplier,
            },
            {
              accuracy: "estimated",
              food: "base",
              kind: "catalog",
              mealId: "dinner",
              multiplier: estimatedMultiplier,
            },
          ],
          mode: "eating",
        })
      );
    const refused = await Effect.runPromise(
      summarize({
        days: mixedDays({ estimatedMultiplier: 0.6, measuredMultiplier: 0.6 }),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );
    const accepted = await Effect.runPromise(
      summarize({
        days: mixedDays({
          estimatedMultiplier: 0.25,
          measuredMultiplier: 0.75,
        }),
        endDateKey: today,
        startDateKey: thirtyDayStart,
        todayDateKey: today,
        weights: thirtyDayWeights,
      })
    );

    assert.deepEqual(_refusalTags(refused), ["EstimatedShareTooHigh"]);
    assert.equal(accepted.maintenance._tag, "MaintenanceEstimateAvailable");
  });

  it("rejects a weight report that does not cover the period", async () => {
    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const stores = yield* makeStores({ days: [], weights: [] });
        const { nutrition, weight } = yield* loadPeriod({
          endDateKey: today,
          startDateKey: "2026-12-07",
          stores,
          weightStartDateKey: "2026-12-08",
        });

        return yield* PeriodSummary.summarizeNutritionPeriod({
          nutrition,
          todayDateKey: nutrition.endDateKey,
          weight,
        }).pipe(Effect.flip);
      })
    );

    assert.equal(error._tag, "PeriodWeightRangeMismatch");
  });

  it("uses the same function for a week, 30 days, 90 days and a year", async () => {
    const lengths = [7, 30, 90, 365];
    const summaries = await Effect.runPromise(
      Effect.forEach(lengths, (dayCount) =>
        Effect.gen(function* () {
          const range = yield* PeriodSummary.trailingPeriodRange({
            dayCount,
            endDateKey: yield* Schema.decodeEffect(Domain.DateKey)(today),
          });

          return yield* summarize({
            days: [],
            endDateKey: range.endDateKey,
            startDateKey: range.startDateKey,
            todayDateKey: today,
            weights: [],
          });
        })
      )
    );

    assert.deepEqual(
      summaries.map((summary) => [
        summary.startDateKey,
        summary.dayAccounting.calendarDayCount,
        summary.needsAttention.unrecordedDays.length,
      ]),
      [
        ["2026-12-07", 7, 6],
        ["2026-11-14", 30, 29],
        ["2026-09-15", 90, 89],
        ["2025-12-14", 365, 364],
      ]
    );
  });

  it("finds the Monday to Sunday week that contains a day", async () => {
    const weeks = await Effect.runPromise(
      Effect.forEach(
        ["2026-12-07", "2026-12-10", "2026-12-13", "2027-01-01", "2024-02-29"],
        (dateKey) =>
          Effect.flatMap(
            Schema.decodeEffect(Domain.DateKey)(dateKey),
            (decoded) => PeriodSummary.weekPeriodRange({ dateKey: decoded })
          )
      )
    );

    assert.deepEqual(
      weeks.map((week) => [week.startDateKey, week.endDateKey]),
      [
        ["2026-12-07", "2026-12-13"],
        ["2026-12-07", "2026-12-13"],
        ["2026-12-07", "2026-12-13"],
        ["2026-12-28", "2027-01-03"],
        ["2024-02-26", "2024-03-03"],
      ]
    );
  });

  it("rejects a period length that is not a positive whole number of days", async () => {
    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const endDateKey = yield* Schema.decodeEffect(Domain.DateKey)(today);

        return yield* PeriodSummary.trailingPeriodRange({
          dayCount: 0,
          endDateKey,
        }).pipe(Effect.flip);
      })
    );

    assert.equal(error._tag, "InvalidPeriodRange");
  });

  it("computes trailing averages over counted days with their day counts", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: [
          planDay({ dateKey: "2026-12-07", multiplier: 1 }),
          planDay({ dateKey: "2026-12-08", multiplier: 2 }),
          { dateKey: "2026-12-09", entries: [], mode: "fasting" },
          planDay({ dateKey: "2026-12-10", multiplier: 3 }),
        ],
        endDateKey: "2026-12-10",
        startDateKey: "2026-12-07",
        todayDateKey: today,
        weights: [],
      })
    );

    assert.deepEqual(
      Effect.runSync(
        Schema.encodeEffect(Schema.Array(PeriodSummary.TrailingAveragePoint))(
          PeriodSummary.trailingNutrientAverages({
            nutrientName: "energyKcal",
            summary,
            windowDays: 2,
          })
        )
      ),
      [
        { average: planEnergyKcal, dateKey: "2026-12-07", dayCount: 1 },
        { average: planEnergyKcal * 1.5, dateKey: "2026-12-08", dayCount: 2 },
        { average: planEnergyKcal * 2, dateKey: "2026-12-09", dayCount: 1 },
        { average: planEnergyKcal * 3, dateKey: "2026-12-10", dayCount: 1 },
      ]
    );
  });

  it("encodes the summary with its schema for transport", async () => {
    const summary = await Effect.runPromise(
      summarize({
        days: [planDay({ dateKey: "2026-12-12", multiplier: 1 })],
        endDateKey: today,
        startDateKey: "2026-12-07",
        todayDateKey: today,
        weights: [],
      })
    );
    const transported = await Effect.runPromise(
      Schema.encodeEffect(PeriodSummary.PeriodSummary)(summary)
    );

    assert.equal(transported.dayAccounting.countedDayCount, 1);
  });
});
