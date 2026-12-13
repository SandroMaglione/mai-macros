import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronLeft } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function BackBar({
  accessibilityLabel,
  detail,
  label,
  onPress,
  trailing,
}: {
  readonly accessibilityLabel?: string;
  readonly detail?: string;
  readonly label: string;
  readonly onPress: () => void;
  readonly trailing?: ReactNode;
}) {
  return (
    <View style={styles.root}>
      <Pressable
        accessibilityLabel={accessibilityLabel ?? `Back to ${label}`}
        accessibilityRole="button"
        hitSlop={spacing.sm}
        onPress={onPress}
        style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
      >
        <ChevronLeft color={color.accent} size={22} strokeWidth={2} />
        <Text numberOfLines={1} style={styles.label}>
          {label}
        </Text>
      </Pressable>
      {detail === undefined ? null : (
        <Text numberOfLines={1} style={styles.detail}>
          {detail}
        </Text>
      )}
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  back: {
    minHeight: layout.minTapTarget,
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xxs,
    marginLeft: -spacing.xs,
  },
  label: {
    ...textStyle.body,
    color: color.accent,
    flexShrink: 1,
  },
  detail: {
    ...textStyle.small,
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
