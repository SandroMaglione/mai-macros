import {
  color,
  estimatedNutrientOpacity,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import { StyleSheet, Text, View } from "react-native";

export function MeterBar({
  colorValue,
  estimated,
  height = 7,
  target,
  total,
}: {
  readonly colorValue: string;
  readonly estimated: number;
  readonly height?: number;
  readonly target: number | undefined;
  readonly total: number;
}) {
  const scale = Math.max(target ?? 0, total);
  const width = scale > 0 ? Math.max(0, Math.min(1, total / scale)) : 0;
  const recorded = Math.max(0, total - estimated);
  const recordedShare = total > 0 ? recorded / total : 0;

  return (
    <View style={[styles.track, { height }]}>
      <View style={[styles.fill, { width: `${width * 100}%` }]}>
        <View
          style={{
            backgroundColor: colorValue,
            width: `${recordedShare * 100}%`,
          }}
        />
        <View
          style={{
            flex: 1,
            backgroundColor: colorValue,
            opacity: estimatedNutrientOpacity,
          }}
        />
      </View>
    </View>
  );
}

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
        <MeterBar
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
    marginVertical: spacing.sm,
  },
  track: {
    overflow: "hidden",
    borderRadius: radius.pill,
    backgroundColor: color.rule,
  },
  fill: {
    height: "100%",
    flexDirection: "row",
    overflow: "hidden",
    borderRadius: radius.pill,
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
