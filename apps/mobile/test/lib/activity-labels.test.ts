import { describe, expect, it } from "@effect/vitest";
import { ActivityEntry, ActivityId } from "@mai/api/activity";
import type { ActivitySummary } from "@mai/api/activity";
import { CredentialId } from "@mai/api/caller";
import * as Domain from "@mai/nutrition/domain";

import { formatNumber } from "@/lib/format";
import {
  activityHeadline,
  actorLabel,
  groupByDay,
  summaryDetail,
  summaryLine,
  timeOfDay,
  undoButtonLabel,
  undoStateLabel,
} from "@/lib/activity-labels";

const _lunch: ActivitySummary = {
  _tag: "MealLogged",
  dateKey: Domain.DateKey.make("2026-12-12"),
  mealId: Domain.MealId.make("lunch"),
  mealName: "Lunch",
  itemCount: 5,
  energyKcal: 758,
  estimatedCount: 2,
  unknownEnergyCount: 1,
  repeatedFromDateKey: Domain.DateKey.make("2026-12-11"),
};

const _entryAt = ({ id, at }: { readonly id: number; readonly at: number }) =>
  new ActivityEntry({
    id: ActivityId.make(id),
    at,
    actor: {
      _tag: "Session",
      credentialId: CredentialId.make("phone0001"),
      name: "Test Phone",
    },
    operation: "MealEntries.create",
    summary: _lunch,
    undo: { _tag: "UndoAvailable" },
  });

describe("activity labels", () => {
  it("describes a logged meal in one line", () => {
    expect(summaryLine(_lunch)).toBe(
      "Lunch · 5 items · 758 kcal · 2 estimated"
    );
    expect(summaryDetail(_lunch)).toBe(
      "Sat 12 Dec · repeated from Fri 11 Dec · 1 without energy"
    );
  });

  it("leads with what happened and keeps the numbers for the detail", () => {
    expect(activityHeadline(_lunch)).toEqual({
      title: "Lunch added",
      detail:
        "5 items · 758 kcal · 2 estimated · Sat 12 Dec · repeated from Fri 11 Dec · 1 without energy",
    });
    expect(
      activityHeadline({
        _tag: "Undone",
        undoneActivityId: ActivityId.make(4),
        undoneOperation: "MealEntries.create",
        undoneSummary: _lunch,
      }).title
    ).toBe("Undid: Lunch added");
  });

  it("formats weight and water like the rest of the app", () => {
    const weight: ActivitySummary = {
      _tag: "WeightSaved",
      dateKey: Domain.DateKey.make("2026-12-12"),
      weightKilograms: 74.7,
      previousWeightKilograms: null,
    };
    const water: ActivitySummary = {
      _tag: "WaterSet",
      dateKey: Domain.DateKey.make("2026-12-12"),
      servings: 7,
      previousServings: null,
    };
    const kilograms = formatNumber({
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
      value: 74.7,
    });
    const litres = formatNumber({ maximumFractionDigits: 2, value: 1.75 });

    expect(summaryLine(weight)).toBe(`Weight ${kilograms} kg`);
    expect(activityHeadline(weight)).toEqual({
      title: "Weight logged",
      detail: `${kilograms} kg · Sat 12 Dec`,
    });
    expect(summaryLine(water)).toBe(`Water ${litres} L`);
    expect(summaryLine(water)).not.toContain("glass");
  });

  it("describes undo and redo entries", () => {
    const undo: ActivitySummary = {
      _tag: "Undone",
      undoneActivityId: ActivityId.make(4),
      undoneOperation: "MealEntries.create",
      undoneSummary: _lunch,
    };
    expect(summaryLine(undo)).toBe(
      "Undid Lunch · 5 items · 758 kcal · 2 estimated"
    );
    expect(undoButtonLabel(undo)).toBe("Redo");
    expect(undoButtonLabel(_lunch)).toBe("Undo");
    expect(
      summaryLine({
        _tag: "Undone",
        undoneActivityId: ActivityId.make(5),
        undoneOperation: "ActivityLog.undo",
        undoneSummary: {
          _tag: "Undone",
          undoneActivityId: ActivityId.make(4),
          undoneOperation: "MealEntries.create",
        },
      })
    ).toBe("Redid MealEntries.create");
  });

  it("names a writer that lost its access", () => {
    expect(
      actorLabel({
        actor: {
          _tag: "Token",
          credentialId: CredentialId.make("gone00001"),
          name: "Old script",
          scope: "agent",
        },
        identity: { ownCredentialId: null, tokenIds: [], connectionIds: [] },
      })
    ).toEqual({ name: "Old script", kind: "access removed" });
  });

  it("says why an entry has no undo", () => {
    expect(undoStateLabel({ _tag: "UndoAvailable" })).toBeNull();
    expect(
      undoStateLabel({ _tag: "Undone", undoneBy: ActivityId.make(9) })
    ).toBe("Undone");
    expect(undoStateLabel({ _tag: "UndoUnavailable", reason: "expired" })).toBe(
      "Too old to undo"
    );
  });

  it("groups entries by the phone's local day", () => {
    const today = new Date(2026, 11, 13, 9, 30).getTime();
    const yesterday = new Date(2026, 11, 12, 20, 0).getTime();
    const earlier = new Date(2026, 11, 10, 7, 5).getTime();
    const groups = groupByDay({
      entries: [
        _entryAt({ id: 4, at: today }),
        _entryAt({ id: 3, at: today - 60_000 }),
        _entryAt({ id: 2, at: yesterday }),
        _entryAt({ id: 1, at: earlier }),
      ],
      today: "2026-12-13",
    });

    expect(
      groups.map((group) => ({
        heading: group.heading,
        ids: group.entries.map((entry) => entry.id),
      }))
    ).toEqual([
      { heading: "Today", ids: [4, 3] },
      { heading: "Yesterday", ids: [2] },
      { heading: "Thu 10 Dec", ids: [1] },
    ]);
    expect(timeOfDay(earlier)).toBe("07:05");
  });
});
