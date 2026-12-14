import { TargetMeter } from "@/components/ui/target-meter";
import { color, spacing, textStyle } from "@/theme/tokens";
import { StyleSheet, Text, View } from "react-native";

export function MacroBar({
  accessibilityLabel,
  amount,
  colorValue,
  estimated,
  label,
  over,
  target,
  targetLabel,
  total,
}: {
  readonly accessibilityLabel: string;
  readonly amount: string;
  readonly colorValue: string;
  readonly estimated: number;
  readonly label: string;
  readonly over: boolean;
  readonly target: number | undefined;
  readonly targetLabel: string;
  readonly total: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={styles.root}
    >
      <Text numberOfLines={1} style={styles.label}>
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
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        <Text style={[styles.amount, over ? styles.amountOver : null]}>
          {amount}
        </Text>
        <Text style={styles.target}>{targetLabel}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minWidth: 0,
    flex: 1,
  },
  label: {
    ...textStyle.bodyStrong,
    fontSize: textStyle.small.fontSize,
  },
  bar: {
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  amount: {
    ...textStyle.number,
  },
  amountOver: {
    color: color.targetExceeded,
  },
  target: {
    ...textStyle.caption,
  },
});
