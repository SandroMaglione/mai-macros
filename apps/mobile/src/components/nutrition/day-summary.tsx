import { MacroBar } from "@/components/ui/macro-bar";
import { TargetMeter } from "@/components/ui/target-meter";
import { formatNumber } from "@/lib/format";
import {
  formatNutrientAmount,
  nutrientTotalDisplay,
} from "@/lib/nutrient-total-display";
import { color, macroColors, spacing, textStyle } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { StyleSheet, Text, View } from "react-native";

const macroNutrients = [
  { key: "protein", label: "Protein", name: "proteinGrams" },
  { key: "carbs", label: "Carbs", name: "carbsGrams" },
  { key: "fat", label: "Fat", name: "fatGrams" },
] as const;

const excludedModes = {
  fasting: { colorValue: color.cool, title: "Fasting day" },
  "not-recorded": { colorValue: color.notRecordedText, title: "Not recorded" },
} as const;

export function DaySummary({
  mode,
  nutrition,
  plan,
}: {
  readonly mode: Domain.DailyLogMode;
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly plan: Domain.Plan;
}) {
  const counted = mode === "eating";
  const energyTarget = Reporting.getPlanNutrientTarget({
    nutrientName: "energyKcal",
    plan,
  });
  const eaten = nutrientTotalDisplay({ name: "energyKcal", nutrition });
  const eatenAmount = formatNumber({
    maximumFractionDigits: 0,
    value: eaten.value,
  });
  const approximate = eaten.amount.startsWith("≈") ? "≈ " : "";

  return (
    <View>
      {mode === "eating" ? null : (
        <View style={styles.excluded}>
          <Text
            accessibilityRole="header"
            style={[
              styles.excludedTitle,
              { color: excludedModes[mode].colorValue },
            ]}
          >
            {excludedModes[mode].title}
          </Text>
          <Text style={styles.muted}>Excluded from averages and trends.</Text>
          <Text style={styles.logged}>
            {eaten.unknown ? "—" : `${approximate}${eatenAmount}`} kcal logged
          </Text>
        </View>
      )}

      {counted && (energyTarget === undefined || energyTarget.amount <= 0) ? (
        <View
          accessible
          accessibilityLabel={`${eaten.amount} kilocalories eaten, no calorie target`}
          style={styles.energy}
        >
          <View style={styles.unitRow}>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              style={styles.display}
            >
              {eaten.amount}
            </Text>
            <Text style={styles.displayUnit}>kcal eaten</Text>
          </View>
          <Text style={[styles.muted, styles.noTarget]}>No calorie target</Text>
        </View>
      ) : null}

      {counted && energyTarget !== undefined && energyTarget.amount > 0 ? (
        <EnergyBalance
          eaten={eaten}
          eatenAmount={eatenAmount}
          target={energyTarget}
        />
      ) : null}

      <View style={styles.macros}>
        {macroNutrients.map(({ key, label, name }) => {
          const planTarget = Reporting.getPlanNutrientTarget({
            nutrientName: name,
            plan,
          });
          const target =
            !counted || planTarget === undefined || planTarget.amount <= 0
              ? undefined
              : planTarget;
          const display = nutrientTotalDisplay({ name, nutrition, target });
          const targetAmount =
            target === undefined
              ? null
              : formatNutrientAmount({
                  maximumFractionDigits: 0,
                  value: target.amount,
                });

          return (
            <MacroBar
              accessibilityLabel={`${label} ${display.amount} grams${targetAmount === null ? "" : ` of ${targetAmount}`}${display.targetState === "over" ? ", over target" : ""}`}
              amount={
                display.unknown
                  ? "—"
                  : `${display.amount.startsWith("≈") ? "≈ " : ""}${formatNutrientAmount({ maximumFractionDigits: 0, value: display.value })}`
              }
              amountColor={
                display.targetState === "over"
                  ? color.targetExceeded
                  : undefined
              }
              colorValue={macroColors[key]}
              estimated={display.estimatedAmount}
              key={name}
              label={label}
              target={target}
              targetLabel={
                targetAmount === null
                  ? display.unknown
                    ? ""
                    : " g"
                  : ` / ${targetAmount} g`
              }
              total={display.value}
            />
          );
        })}
      </View>
    </View>
  );
}

function EnergyBalance({
  eaten,
  eatenAmount,
  target,
}: {
  readonly eaten: ReturnType<typeof nutrientTotalDisplay>;
  readonly eatenAmount: string;
  readonly target: Reporting.NutrientTarget;
}) {
  const remaining = Math.round(target.amount - eaten.value);
  const withinAllowance =
    target.semantics === "minimum" &&
    target.upperBound !== undefined &&
    eaten.value <= target.upperBound;
  const balance = formatNumber({
    maximumFractionDigits: 0,
    value: Math.abs(remaining),
  });
  const approximate = eaten.amount.startsWith("≈") ? "≈ " : "";
  const targetAmount = formatNumber({
    maximumFractionDigits: 0,
    value: target.amount,
  });
  const label =
    remaining > 0
      ? "kcal left"
      : remaining === 0
        ? "kcal left · target reached"
        : "kcal over";
  const balanceColor =
    remaining > 0
      ? color.text
      : remaining === 0 || withinAllowance
        ? color.targetReached
        : color.targetExceeded;

  return (
    <View
      accessible
      accessibilityLabel={
        eaten.unknown
          ? `Calories unknown, target ${targetAmount} kilocalories`
          : `${approximate}${balance} ${remaining < 0 ? "kilocalories over" : "kilocalories left"}, ${eatenAmount} eaten of ${targetAmount}`
      }
      style={styles.energy}
    >
      <View style={styles.unitRow}>
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          style={[styles.display, { color: balanceColor }]}
        >
          {eaten.unknown ? "—" : `${approximate}${balance}`}
        </Text>
        <Text style={styles.displayUnit}>{label}</Text>
      </View>
      <View style={styles.meter}>
        <TargetMeter
          colorValue={color.nutritionEnergy}
          estimated={eaten.estimatedAmount}
          size="energy"
          target={target}
          total={eaten.value}
        />
      </View>
      <View style={styles.pair}>
        <Text style={styles.pairValue}>
          {eaten.unknown ? "—" : `${approximate}${eatenAmount}`}
          <Text style={styles.pairLabel}> eaten</Text>
        </Text>
        <Text style={styles.pairValue}>
          <Text style={styles.pairLabel}>Target </Text>
          {targetAmount}
          <Text style={styles.pairLabel}> kcal</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  excluded: {
    gap: spacing.sm,
    marginTop: spacing.xxxl,
  },
  excludedTitle: {
    ...textStyle.title,
  },
  muted: {
    ...textStyle.body,
    color: color.textMuted,
  },
  logged: {
    ...textStyle.bodyStrong,
    marginTop: spacing.sm,
    fontVariant: ["tabular-nums"],
  },
  energy: {
    marginTop: spacing.xxxl,
  },
  unitRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
  },
  display: {
    ...textStyle.display,
    flexShrink: 1,
  },
  displayUnit: {
    ...textStyle.heading,
    color: color.textMuted,
  },
  noTarget: {
    marginTop: spacing.sm,
  },
  meter: {
    marginTop: spacing.md + 1,
    marginBottom: spacing.sm + 1,
  },
  pair: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  pairValue: {
    ...textStyle.number,
  },
  pairLabel: {
    ...textStyle.small,
  },
  macros: {
    marginTop: spacing.section,
  },
});
