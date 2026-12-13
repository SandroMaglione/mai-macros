import { describe, expect, it } from "@effect/vitest";
import * as Domain from "@mai/nutrition/domain";

import {
  formatDateRange,
  formatSignedKcal,
  formatSignedKilograms,
  formatWeekday,
  formatWeekdayShort,
  loggedDaysLabel,
  maintenanceDerivationText,
  maintenanceRefusalShortText,
  maintenanceRefusalText,
  offTargetLabel,
} from "@/lib/period-labels";

const _accounting = {
  absentDayCount: 1,
  calendarDayCount: 7,
  countedDayCount: 4,
  daysWithEntries: 5,
  eatingDayCount: 5,
  eatingWithoutEntriesDayCount: 0,
  elapsedDayCount: 7,
  fastingDayCount: 1,
  futureDayCount: 0,
  includesToday: true,
  lastDayInProgress: true,
  loggedDayCount: 6,
  notRecordedDayCount: 0,
  pastDayCount: 6,
};

const _offTargetDay = ({
  dateKey,
  status,
}: {
  readonly dateKey: string;
  readonly status: "above" | "below";
}) => ({
  dateKey: Domain.DateKey.make(dateKey),
  status,
  target: 2000,
  value: status === "above" ? 2400 : 1600,
});

describe("period labels", () => {
  it("says on how many counted days a nutrient was off target", () => {
    expect(
      offTargetLabel({
        item: {
          days: [
            _offTargetDay({ dateKey: "2026-12-07", status: "above" }),
            _offTargetDay({ dateKey: "2026-12-08", status: "below" }),
          ],
          evaluatedDayCount: 4,
          nutrientName: "energyKcal",
          semantics: "minimum",
        },
      })
    ).toBe("Over on 1 and under on 1 of 4 counted days");
    expect(
      offTargetLabel({
        item: {
          days: [
            _offTargetDay({ dateKey: "2026-12-07", status: "above" }),
            _offTargetDay({ dateKey: "2026-12-08", status: "above" }),
          ],
          evaluatedDayCount: 4,
          nutrientName: "saturatedFatGrams",
          semantics: "maximum",
        },
      })
    ).toBe("Over the limit on 2 of 4 counted days");
    expect(
      offTargetLabel({
        item: {
          days: [_offTargetDay({ dateKey: "2026-12-07", status: "below" })],
          evaluatedDayCount: 1,
          nutrientName: "proteinGrams",
          semantics: "minimum",
        },
      })
    ).toBe("Under target on 1 of 1 counted day");
  });

  it("formats week and range dates from date keys in any time zone", () => {
    expect(
      formatDateRange({ endDateKey: "2026-12-13", startDateKey: "2026-12-07" })
    ).toBe("7 – 13 Dec");
    expect(
      formatDateRange({ endDateKey: "2027-01-03", startDateKey: "2026-12-28" })
    ).toBe("28 Dec – 3 Jan");
    expect(formatWeekday({ dateKey: "2026-12-10" })).toBe("Thursday");
  });

  it("signs a weight change and never shows minus zero", () => {
    expect(formatSignedKilograms({ value: -0.24 })).toBe("−0.2");
    expect(formatSignedKilograms({ value: 1.25 })).toBe("+1.3");
    expect(formatSignedKilograms({ value: -0.01 })).toBe("±0.0");
  });

  it("counts logged days against the days so far", () => {
    expect(loggedDaysLabel({ dayAccounting: _accounting })).toBe("6 of 7 days");
    expect(
      loggedDaysLabel({
        dayAccounting: {
          ..._accounting,
          elapsedDayCount: 3,
          futureDayCount: 4,
          loggedDayCount: 2,
        },
      })
    ).toBe("2 of 3 days so far");
  });

  it("explains each reason a maintenance estimate is refused", () => {
    expect(
      maintenanceRefusalText({
        reason: {
          _tag: "WeightSpanTooShort",
          minimumSpanDays: 14,
          spanDays: 6,
        },
      })
    ).toBe("Your weigh-ins cover 6 days. It needs at least 14 to see a trend.");
    expect(
      maintenanceRefusalText({
        reason: {
          _tag: "TooFewCountedDays",
          countedDayCount: 8,
          minimumCountedDays: 63,
          pastDayCount: 89,
        },
      })
    ).toBe(
      "8 of the 89 days so far have calories fully logged. It needs at least 63."
    );
    expect(
      maintenanceRefusalText({
        reason: {
          _tag: "TooFewWeighIns",
          minimumWeighIns: 26,
          weighInCount: 1,
        },
      })
    ).toBe("You weighed in 1 time. It needs at least 26 over this range.");
    expect(
      maintenanceRefusalText({
        reason: {
          _tag: "EstimatedShareTooHigh",
          estimatedEnergyShare: 0.31,
          maximumEstimatedEnergyShare: 0.25,
        },
      })
    ).toBe("31% of your calories are estimated. It needs 25% or less.");
  });

  it("explains how the maintenance estimate was derived", () => {
    expect(
      maintenanceDerivationText({
        estimate: {
          _tag: "MaintenanceEstimateAvailable",
          averageIntakeKcal: 2700,
          energyBalanceKcalPerDay: -210,
          energyPerKilogramKcal: 7700,
          estimatedEnergyShare: 0.09,
          intakeDayCount: 80,
          maintenanceKcalPerDay: 2910,
          weighInCount: 70,
          weightChangeKilograms: -2.45,
          weightSpanDays: 90,
        },
      })
    ).toBe(
      "You ate 2,700 kcal a day on average over 80 days fully logged. Your weight trend fell 2.5 kg over 90 days. At 7,700 kcal per kg, that is about 210 kcal a day less than you burned."
    );
  });
});

describe("short period labels", () => {
  it("names the weekday in short form", () => {
    expect(formatWeekdayShort({ dateKey: "2026-12-14" })).toBe("Mon");
    expect(formatWeekdayShort({ dateKey: "2026-12-13" })).toBe("Sun");
  });

  it("signs a calorie difference and keeps zero neutral", () => {
    expect(formatSignedKcal({ value: 179.4 })).toBe("+179");
    expect(formatSignedKcal({ value: -1250 })).toBe("−1,250");
    expect(formatSignedKcal({ value: 0.3 })).toBe("±0");
  });

  it("says in a few words what the maintenance estimate still needs", () => {
    expect(
      maintenanceRefusalShortText({
        reason: {
          _tag: "TooFewWeighIns",
          minimumWeighIns: 6,
          weighInCount: 3,
        },
      })
    ).toBe("3 of 6 weigh-ins needed");
    expect(
      maintenanceRefusalShortText({
        reason: {
          _tag: "TooFewCountedDays",
          countedDayCount: 4,
          minimumCountedDays: 14,
          pastDayCount: 20,
        },
      })
    ).toBe("4 of 14 complete days needed");
    expect(
      maintenanceRefusalShortText({
        reason: {
          _tag: "WeightSpanTooShort",
          minimumSpanDays: 14,
          spanDays: 9,
        },
      })
    ).toBe("Weigh-ins span 9 days of 14 needed");
    expect(
      maintenanceRefusalShortText({
        reason: {
          _tag: "EstimatedShareTooHigh",
          estimatedEnergyShare: 0.42,
          maximumEstimatedEnergyShare: 0.25,
        },
      })
    ).toBe("42% of calories are estimated");
  });
});
