import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronRight, Plus } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function MealRow({
  accessibilityHint,
  accessibilityLabel,
  disabled,
  divider,
  name,
  onPress,
  unit,
  value,
}: {
  readonly accessibilityHint: string;
  readonly accessibilityLabel: string;
  readonly disabled: boolean;
  readonly divider: boolean;
  readonly name: string;
  readonly onPress: () => void;
  readonly unit: string;
  readonly value: string | null;
}) {
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.root,
        divider ? styles.divider : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text numberOfLines={1} style={styles.name}>
        {name}
      </Text>
      {value === null ? (
        <View style={styles.action}>
          <Plus color={color.accent} size={17} strokeWidth={2.2} />
          <Text style={styles.actionLabel}>Add</Text>
        </View>
      ) : (
        <>
          <Text numberOfLines={1} style={styles.value}>
            {value}
            <Text style={styles.unit}> {unit}</Text>
          </Text>
          <ChevronRight color={color.textMuted} size={16} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  pressed: {
    opacity: 0.72,
  },
  name: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
  value: {
    ...textStyle.number,
    flexShrink: 0,
  },
  unit: {
    ...textStyle.caption,
  },
  action: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  actionLabel: {
    ...textStyle.action,
  },
});
