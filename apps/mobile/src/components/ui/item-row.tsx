import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { ChevronRight } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function ItemRow({
  accessibilityHint,
  accessibilityLabel,
  accessory,
  detail,
  disabled = false,
  divider,
  markerColor,
  onPress,
  title,
  value,
}: {
  readonly accessibilityHint?: string;
  readonly accessibilityLabel: string;
  readonly accessory?: ReactNode;
  readonly detail: string | null;
  readonly disabled?: boolean;
  readonly divider: boolean;
  readonly markerColor?: string;
  readonly onPress: () => void;
  readonly title: string;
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
      {markerColor === undefined ? null : (
        <View style={[styles.marker, { backgroundColor: markerColor }]} />
      )}
      <View style={styles.copy}>
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {detail === null ? null : (
          <View style={styles.detailRow}>
            {accessory}
            <Text numberOfLines={1} style={styles.detail}>
              {detail}
            </Text>
          </View>
        )}
      </View>
      {value === null ? null : (
        <Text numberOfLines={1} style={styles.value}>
          {value}
        </Text>
      )}
      <ChevronRight color={color.textMuted} size={16} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.itemRowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  pressed: {
    opacity: 0.72,
  },
  marker: {
    width: layout.portionMarker,
    height: layout.portionMarker,
    borderRadius: radius.xs,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    ...textStyle.bodyStrong,
  },
  detailRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  detail: {
    ...textStyle.small,
    flexShrink: 1,
  },
  value: {
    ...textStyle.number,
    flexShrink: 0,
  },
});
