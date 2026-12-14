import { describe, expect, it } from "@effect/vitest";

import { mondayFirstMonthGrid, shiftMonthStart } from "@/lib/date-keys";

describe("date keys", () => {
  it("moves to the first day of an earlier or later month", () => {
    expect(shiftMonthStart({ dateKey: "2026-12-14", months: 0 })).toBe(
      "2026-12-01"
    );
    expect(shiftMonthStart({ dateKey: "2026-12-14", months: 1 })).toBe(
      "2027-01-01"
    );
    expect(shiftMonthStart({ dateKey: "2026-03-31", months: -1 })).toBe(
      "2026-02-01"
    );
  });

  it("lays out a month in whole weeks that start on Monday", () => {
    const grid = mondayFirstMonthGrid({ monthStartDateKey: "2026-12-01" });

    expect(grid.length % 7).toBe(0);
    expect(grid.slice(0, 2)).toEqual([null, "2026-12-01"]);
    expect(grid.filter((cell) => cell !== null)).toHaveLength(31);
    expect(grid.at(-4)).toBe("2026-12-31");
  });
});
