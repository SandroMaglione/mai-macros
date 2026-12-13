import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { Effect, Schema } from "effect";
import { afterEach, beforeEach, vi } from "vitest";

const _plan = Schema.decodeEffect(Domain.Plan)({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Default",
  meals: [{ id: "breakfast", name: "Breakfast", position: 0, createdAt: 100 }],
  proteinTargetGrams: 100,
  carbsTargetGrams: 200,
  fatTargetGrams: 60,
  createdAt: 100,
});

describe.each(["Pacific/Auckland", "Pacific/Kiritimati", "Pacific/Pago_Pago"])(
  "buildInsightContext with the device in %s",
  (timeZone) => {
    const originalTimeZone = process.env.TZ;

    beforeEach(() => {
      process.env.TZ = timeZone;
      vi.resetModules();
    });

    afterEach(() => {
      if (originalTimeZone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTimeZone;
      }
    });

    it.effect("formats a date key as its own calendar date", () =>
      Effect.gen(function* () {
        expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
          timeZone
        );

        const { buildInsightContext } = yield* Effect.promise(
          () => import("@/lib/nutrition-report-insights/context")
        );
        const context = buildInsightContext({
          report: {
            activePlan: yield* Effect.orDie(_plan),
            days: [],
            endDateKey: Domain.DateKey.make("2026-12-31"),
            startDateKey: Domain.DateKey.make("2026-12-01"),
          },
          todayDateKey: Domain.DateKey.make("2026-12-31"),
        });

        expect(
          context.formatDate({ dateKey: Domain.DateKey.make("2026-12-01") })
        ).toBe("1 Dec 2026");
        expect(
          context.formatDate({ dateKey: Domain.DateKey.make("2026-12-31") })
        ).toBe("31 Dec 2026");
      })
    );
  }
);

const _reportDay = Effect.fn("reportDay")(function* ({
  dateKey,
  logged,
}: {
  readonly dateKey: string;
  readonly logged: boolean;
}) {
  const plan = yield* Effect.orDie(_plan);
  const mealEntries = logged
    ? [
        yield* Schema.decodeUnknownEffect(Domain.OneOffMealEntry)({
          id: `00000000-0000-4000-8000-0000000000${dateKey.slice(-2)}`,
          dateKey,
          mealId: "breakfast",
          kind: "one-off",
          name: "Porridge",
          amountDescription: "1 bowl",
          note: "",
          nutrients: {
            energyKcal: { _tag: "Recorded", value: 650 },
            proteinGrams: { _tag: "Recorded", value: 25 },
            carbsGrams: { _tag: "Recorded", value: 90 },
            fatGrams: { _tag: "Recorded", value: 20 },
            fiberGrams: { _tag: "Recorded", value: 8 },
            sugarGrams: { _tag: "Recorded", value: 12 },
            saturatedFatGrams: { _tag: "Recorded", value: 4 },
            saltGrams: { _tag: "Recorded", value: 1 },
          },
          createdAt: 300,
          updatedAt: 300,
        }).pipe(Effect.orDie),
      ]
    : [];
  const nutrition = Reporting.calculateMealEntriesNutrientTotals({
    foods: [],
    mealEntries,
  });

  return {
    costTotals: Reporting.calculateEntriesCostTotals({ entries: [] }),
    coverage: nutrition.coverage,
    dailyLog: yield* Schema.decodeEffect(Domain.DailyLog)({
      createdAt: 100,
      dateKey,
      planId: plan.id,
      updatedAt: 100,
    }).pipe(Effect.orDie),
    dateKey: Domain.DateKey.make(dateKey),
    entries: mealEntries.map((mealEntry) => ({
      cost: null,
      food: null,
      mealEntry,
      nutrients: {},
    })),
    isInsideExpectedPlanRange: false,
    mealEntries,
    nutrition,
    plan,
    targetStatuses: [],
    totals: nutrition.totals,
  };
});

describe("buildInsightContext counted days", () => {
  it.effect(
    "averages only past days with entries, like the period summary",
    () =>
      Effect.gen(function* () {
        const { buildInsightContext } = yield* Effect.promise(
          () => import("@/lib/nutrition-report-insights/context")
        );
        const context = buildInsightContext({
          report: {
            activePlan: yield* Effect.orDie(_plan),
            days: [
              yield* _reportDay({ dateKey: "2026-12-11", logged: true }),
              yield* _reportDay({ dateKey: "2026-12-12", logged: false }),
              yield* _reportDay({ dateKey: "2026-12-13", logged: true }),
            ],
            endDateKey: Domain.DateKey.make("2026-12-13"),
            startDateKey: Domain.DateKey.make("2026-12-11"),
          },
          todayDateKey: Domain.DateKey.make("2026-12-13"),
        });

        expect(context.dayCount).toBe(1);
        expect(context.averageTotals.energyKcal).toBe(650);
      })
  );
});
