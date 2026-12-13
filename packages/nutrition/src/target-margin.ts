import { Array } from "effect";

import type {
  NutrientTargetSemantics,
  NutrientTargetStatus,
} from "./reporting.ts";
import type { NutritionReportDay } from "./services/nutrition-reports.ts";

export type NutritionTargetTrend = "above" | "below" | "inside";

export const nutritionTargetTrendMarginFraction = 0.05;

export function getNutritionTargetTrend({
  actual,
  target,
}: {
  readonly actual: number;
  readonly target: number;
}): NutritionTargetTrend {
  return target <= 0
    ? actual > 0
      ? "above"
      : "inside"
    : actual >= target * (1 + nutritionTargetTrendMarginFraction)
      ? "above"
      : actual <= target * (1 - nutritionTargetTrendMarginFraction)
        ? "below"
        : "inside";
}

export function isInsideNutritionTargetMargin({
  actual,
  semantics,
  target,
}: {
  readonly actual: number;
  readonly semantics: NutrientTargetSemantics;
  readonly target: number;
}): boolean {
  const trend = getNutritionTargetTrend({ actual, target });

  return semantics === "minimum" ? trend !== "below" : trend !== "above";
}

export function isNutrientTargetStatusOnTarget({
  status,
}: {
  readonly status: NutrientTargetStatus;
}): boolean {
  return (
    status.status === "inside" &&
    isInsideNutritionTargetMargin({
      actual: status.value,
      semantics: status.semantics,
      target: status.amount,
    })
  );
}

export function isNutritionReportDayOnTarget({
  day,
}: {
  readonly day: NutritionReportDay;
}): boolean {
  return (
    day.isInsideExpectedPlanRange &&
    Array.isReadonlyArrayNonEmpty(day.targetStatuses) &&
    day.targetStatuses.every((status) =>
      isInsideNutritionTargetMargin({
        actual: status.value,
        semantics: status.semantics,
        target: status.amount,
      })
    )
  );
}
