import { IconButton } from "@/components/ui/icon-button";
import type { PeriodStep } from "@/components/ui/period-header";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { Minus, Plus } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

export type StepperStep = PeriodStep & { readonly disabled: boolean };

export function Stepper({
  decrement,
  detail,
  increment,
  value,
  valueColor = color.text,
}: {
  readonly decrement: StepperStep;
  readonly detail: string;
  readonly increment: StepperStep;
  readonly value: string;
  readonly valueColor?: string;
}) {
  return (
    <View style={styles.root}>
      <IconButton
        accessibilityLabel={decrement.accessibilityLabel}
        disabled={decrement.disabled}
        icon={Minus}
        onPress={decrement.onPress}
        size="regular"
      />
      <View
        accessibilityLiveRegion="polite"
        accessible
        accessibilityLabel={`${value}, ${detail}`}
        style={styles.reading}
      >
        <Text
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[styles.value, { color: valueColor }]}
        >
          {value}
        </Text>
        <Text numberOfLines={1} style={styles.detail}>
          {detail}
        </Text>
      </View>
      <IconButton
        accessibilityLabel={increment.accessibilityLabel}
        disabled={increment.disabled}
        icon={Plus}
        onPress={increment.onPress}
        size="regular"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  reading: {
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    gap: spacing.xxs,
  },
  value: {
    ...textStyle.title2,
    fontVariant: ["tabular-nums"],
  },
  detail: {
    ...textStyle.small,
  },
});
