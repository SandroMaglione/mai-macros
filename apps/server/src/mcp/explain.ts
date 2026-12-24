import type { NutrientValue } from "@mai/nutrition/domain";
import type {
  MaintenanceEstimate,
  MaintenanceRefusal,
} from "@mai/nutrition/period-summary";
import type { NutrientName } from "@mai/nutrition/reporting";
import { Match } from "effect";

export const nutrientValue = (options: {
  readonly value: number | undefined;
  readonly estimated: boolean;
}): NutrientValue =>
  options.value === undefined
    ? { _tag: "Unknown" }
    : options.estimated
      ? { _tag: "Estimated", value: options.value }
      : { _tag: "Recorded", value: options.value };

export const oneOffNutrients = (options: {
  readonly values: Partial<Record<NutrientName, number>>;
  readonly estimated: boolean;
}) => ({
  energyKcal: nutrientValue({
    value: options.values.energyKcal,
    estimated: options.estimated,
  }),
  proteinGrams: nutrientValue({
    value: options.values.proteinGrams,
    estimated: options.estimated,
  }),
  carbsGrams: nutrientValue({
    value: options.values.carbsGrams,
    estimated: options.estimated,
  }),
  fatGrams: nutrientValue({
    value: options.values.fatGrams,
    estimated: options.estimated,
  }),
  fiberGrams: nutrientValue({
    value: options.values.fiberGrams,
    estimated: options.estimated,
  }),
  sugarGrams: nutrientValue({
    value: options.values.sugarGrams,
    estimated: options.estimated,
  }),
  saturatedFatGrams: nutrientValue({
    value: options.values.saturatedFatGrams,
    estimated: options.estimated,
  }),
  saltGrams: nutrientValue({
    value: options.values.saltGrams,
    estimated: options.estimated,
  }),
});

export const maintenanceRefusalText = (reason: MaintenanceRefusal) =>
  Match.value(reason).pipe(
    Match.tag("WeightSpanTooShort", (short) => ({
      reason: "weigh-ins-span-too-short" as const,
      text: `weigh-ins span ${short.spanDays} days, at least ${short.minimumSpanDays} are needed`,
    })),
    Match.tag("TooFewCountedDays", (few) => ({
      reason: "too-few-counted-days" as const,
      text: `${few.countedDayCount} fully logged days, at least ${few.minimumCountedDays} are needed`,
    })),
    Match.tag("TooFewWeighIns", (few) => ({
      reason: "too-few-weigh-ins" as const,
      text: `${few.weighInCount} weigh-ins, at least ${few.minimumWeighIns} are needed`,
    })),
    Match.tag("EstimatedShareTooHigh", (share) => ({
      reason: "too-much-estimated" as const,
      text: `${Math.round(share.estimatedEnergyShare * 100)}% of energy is estimated, at most ${Math.round(share.maximumEstimatedEnergyShare * 100)}% is allowed`,
    })),
    Match.exhaustive
  );

export const describeMaintenance = (maintenance: MaintenanceEstimate) =>
  maintenance._tag === "MaintenanceEstimateAvailable"
    ? `Estimated maintenance is about ${Math.round(maintenance.maintenanceKcalPerDay)} kcal a day, from an average intake of ${Math.round(maintenance.averageIntakeKcal)} kcal over ${maintenance.intakeDayCount} days (fasting days included) and a weight change of ${Math.round(maintenance.weightChangeKilograms * 10) / 10} kg over ${maintenance.weightSpanDays} days.`
    : `No maintenance estimate yet: ${maintenance.reasons
        .map((reason) => maintenanceRefusalText(reason).text)
        .join("; ")}.`;
