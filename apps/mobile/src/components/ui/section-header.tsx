import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function SectionHeader({
  actionAccessibilityLabel,
  actionLabel,
  detail,
  onAction,
  title,
}: {
  readonly actionAccessibilityLabel?: string;
  readonly actionLabel?: string;
  readonly detail?: string;
  readonly onAction?: () => void;
  readonly title: string;
}) {
  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      {detail === undefined ? null : (
        <Text numberOfLines={1} style={styles.detail}>
          {detail}
        </Text>
      )}
      {actionLabel === undefined || onAction === undefined ? null : (
        <Pressable
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          accessibilityRole="button"
          hitSlop={spacing.sm}
          onPress={onAction}
          style={({ pressed }) => [
            styles.action,
            pressed ? styles.pressed : null,
          ]}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
          <ChevronRight color={color.accent} size={15} strokeWidth={2.2} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.minTapTarget + spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  title: {
    ...textStyle.heading,
    minWidth: 0,
    flex: 1,
  },
  detail: {
    ...textStyle.caption,
  },
  action: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xxs,
  },
  actionLabel: {
    ...textStyle.action,
  },
  pressed: {
    opacity: 0.72,
  },
});
