import type * as Domain from "@mai/nutrition/domain";
import * as PeriodSummary from "@mai/nutrition/period-summary";
import type * as NutritionReports from "@mai/nutrition/services/nutrition-reports";

import { buildInsightContext } from "./nutrition-report-insights/context.ts";
import { dietConcentrationInsightModule } from "./nutrition-report-insights/rules/diet-concentration.ts";
import { foodContributionInsightModule } from "./nutrition-report-insights/rules/food-contribution.ts";
import { mealBalanceInsightModule } from "./nutrition-report-insights/rules/meal-balance.ts";
import { nutrientConcentrationInsightModule } from "./nutrition-report-insights/rules/nutrient-concentration.ts";
import { repeatedFoodInsightModule } from "./nutrition-report-insights/rules/repeated-food.ts";
import { targetDeviationInsightModule } from "./nutrition-report-insights/rules/target-deviation.ts";
import { volumeDensityInsightModule } from "./nutrition-report-insights/rules/volume-density.ts";
import { selectNutritionReportInsights } from "./nutrition-report-insights/selection.ts";
import type {
  NutritionReportInsight,
  NutritionReportInsightModule,
} from "./nutrition-report-insights/types.ts";

export type {
  NutritionReportInsight,
  NutritionReportInsightKind,
  NutritionReportInsightPart,
} from "./nutrition-report-insights/types.ts";

const nutritionReportInsightModules = [
  foodContributionInsightModule,
  mealBalanceInsightModule,
  volumeDensityInsightModule,
  targetDeviationInsightModule,
  nutrientConcentrationInsightModule,
  dietConcentrationInsightModule,
  repeatedFoodInsightModule,
] as const satisfies readonly NutritionReportInsightModule[];

export function getNutritionReportInsights({
  limit,
  report,
  todayDateKey,
}: {
  readonly limit: number;
  readonly report: NutritionReports.NutritionReportRange;
  readonly todayDateKey: Domain.DateKey;
}): readonly NutritionReportInsight[] {
  const countedDays = PeriodSummary.completeNutritionDays({
    report,
    todayDateKey,
  });
  if (
    countedDays.some(
      (day) =>
        day.entries.some((entry) => entry.food === null) ||
        Object.values(day.nutrition.estimatedCoverage).some(
          (count) => count > 0
        )
    )
  )
    return [];
  const context = buildInsightContext({ report, todayDateKey });
  const moduleResults = nutritionReportInsightModules.map((insightModule) => ({
    insights: insightModule.collect(context),
    insightModule,
  }));

  return selectNutritionReportInsights({
    limit,
    moduleResults,
  });
}
