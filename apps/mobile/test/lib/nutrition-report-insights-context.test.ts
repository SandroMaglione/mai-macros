import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";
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
