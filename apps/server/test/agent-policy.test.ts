import { describe, expect, it } from "@effect/vitest";

import { planToolAllows } from "../src/services/agent-policy.ts";
import { RowChange } from "../src/services/row-capture.ts";

const _change = (options: {
  readonly table: string;
  readonly before: string | null;
  readonly after: string | null;
}) =>
  new RowChange({
    seq: 1,
    activityId: 1,
    table: options.table,
    key: '["key"]',
    before: options.before,
    after: options.after,
  });

const Entry =
  '{"id":"entry","date_key":"2026-12-10","meal_id":"breakfast","quantity_amount":40,"updated_at":1}';
const MovedEntry =
  '{"id":"entry","date_key":"2026-12-10","meal_id":"morning","quantity_amount":40,"updated_at":2}';
const MovedAndChangedEntry =
  '{"id":"entry","date_key":"2026-12-10","meal_id":"morning","quantity_amount":400,"updated_at":2}';

const Day =
  '{"date_key":"2026-12-10","plan_id":"training","mode":"eating","water_servings":2,"updated_at":1}';
const SwitchedDay =
  '{"date_key":"2026-12-10","plan_id":"rest","mode":"eating","water_servings":2,"updated_at":2}';
const SwitchedAndDriedDay =
  '{"date_key":"2026-12-10","plan_id":"rest","mode":"eating","water_servings":0,"updated_at":2}';

describe("planToolAllows", () => {
  it("lets set_day_plan move an entry and switch a day's plan, and nothing else", () => {
    const allows = (options: {
      readonly table: string;
      readonly before: string | null;
      readonly after: string | null;
    }) =>
      planToolAllows({
        operation: "Mcp.set_day_plan",
        change: _change(options),
      });
    expect(
      allows({ table: "meal_entries", before: Entry, after: MovedEntry })
    ).toBe(true);
    expect(
      allows({
        table: "meal_entries",
        before: Entry,
        after: MovedAndChangedEntry,
      })
    ).toBe(false);
    expect(allows({ table: "meal_entries", before: Entry, after: null })).toBe(
      false
    );
    expect(
      allows({ table: "daily_logs", before: Day, after: SwitchedDay })
    ).toBe(true);
    expect(
      allows({ table: "daily_logs", before: Day, after: SwitchedAndDriedDay })
    ).toBe(false);
    expect(
      allows({
        table: "plans",
        before: '{"id":"training","name":"Training"}',
        after: '{"id":"training","name":"Other"}',
      })
    ).toBe(false);
  });

  it("lets edit_plan change plans and the active plan, but no day or entry", () => {
    const allows = (options: {
      readonly table: string;
      readonly before: string | null;
      readonly after: string | null;
    }) =>
      planToolAllows({ operation: "Mcp.edit_plan", change: _change(options) });
    expect(
      allows({
        table: "plan_meals",
        before: '{"id":"lunch","name":"Lunch"}',
        after: null,
      })
    ).toBe(true);
    expect(
      allows({
        table: "active_meal_plan_selections",
        before: '{"id":"active-meal-plan","plan_id":"a","updated_at":1}',
        after: '{"id":"active-meal-plan","plan_id":"b","updated_at":2}',
      })
    ).toBe(true);
    expect(
      allows({ table: "daily_logs", before: Day, after: SwitchedDay })
    ).toBe(false);
  });

  it("gives other operations no exception", () => {
    expect(
      planToolAllows({
        operation: "Mcp.log_meal",
        change: _change({
          table: "daily_logs",
          before: Day,
          after: SwitchedDay,
        }),
      })
    ).toBe(false);
    expect(
      planToolAllows({
        operation: "DailyLogs.changePlan",
        change: _change({
          table: "meal_entries",
          before: Entry,
          after: MovedEntry,
        }),
      })
    ).toBe(false);
  });
});
