import { TargetMeter } from "@/components/ui/target-meter";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import type { Reporting } from "@mai/nutrition";
import { StyleSheet, Text, View } from "react-native";

export function MacroBar({
  accessibilityLabel,
  amount,
  amountColor,
  colorValue,
  estimated,
  label,
  target,
  targetLabel,
  total,
}: {
  readonly accessibilityLabel: string;
  readonly amount: string;
  readonly amountColor?: string;
  readonly colorValue: string;
  readonly estimated: number;
  readonly label: string;
  readonly target: Reporting.NutrientTarget | undefined;
  readonly targetLabel: string;
  readonly total: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={styles.root}
    >
      <Text numberOfLines={1} style={[styles.label, { color: colorValue }]}>
        {label}
      </Text>
      <View style={styles.bar}>
        <TargetMeter
          colorValue={colorValue}
          estimated={estimated}
          target={target}
          total={total}
        />
      </View>
      <Text
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        numberOfLines={1}
        style={styles.value}
      >
        <Text
          style={[
            styles.amount,
            amountColor === undefined ? null : { color: amountColor },
          ]}
        >
          {amount}
        </Text>
        <Text style={styles.target}>{targetLabel}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
  },
  label: {
    ...textStyle.bodyStrong,
    width: 62,
    fontSize: 15,
  },
  bar: {
    minWidth: 0,
    flex: 1,
  },
  value: {
    width: 104,
    textAlign: "right",
  },
  amount: {
    ...textStyle.number,
    fontSize: 15,
  },
  target: {
    ...textStyle.caption,
    color: color.textMuted,
  },
});
