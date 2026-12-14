import { IconButton } from "@/components/ui/icon-button";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export type PeriodStep = {
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
};

export function PeriodHeader({
  detail,
  next,
  onPressTitle,
  previous,
  title,
  trailing,
}: {
  readonly detail?: string;
  readonly next?: PeriodStep;
  readonly onPressTitle: () => void;
  readonly previous?: PeriodStep;
  readonly title: string;
  readonly trailing?: ReactNode;
}) {
  const stepping = previous !== undefined && next !== undefined;

  return (
    <View style={styles.root}>
      {previous === undefined ? null : (
        <IconButton
          accessibilityLabel={previous.accessibilityLabel}
          icon={ChevronLeft}
          onPress={previous.onPress}
          size="regular"
          variant="ghost"
        />
      )}
      <Pressable
        accessibilityHint="Opens Day, Week, Month and a date picker"
        accessibilityLabel={`${title}, choose view`}
        accessibilityRole="button"
        onPress={onPressTitle}
        style={({ pressed }) => [
          styles.title,
          stepping ? styles.titleCentered : null,
          pressed ? styles.pressed : null,
        ]}
      >
        <Text
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          numberOfLines={1}
          style={styles.label}
        >
          {title}
        </Text>
        <ChevronDown color={color.accent} size={16} strokeWidth={2.2} />
      </Pressable>
      {detail === undefined ? null : (
        <Text numberOfLines={1} style={styles.detail}>
          {detail}
        </Text>
      )}
      {next === undefined ? null : (
        <IconButton
          accessibilityLabel={next.accessibilityLabel}
          icon={ChevronRight}
          onPress={next.onPress}
          size="regular"
          variant="ghost"
        />
      )}
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  title: {
    minHeight: layout.controlHeight,
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 3,
  },
  titleCentered: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  label: {
    ...textStyle.heading,
    flexShrink: 1,
  },
  detail: {
    ...textStyle.small,
    minWidth: 0,
    flex: 1,
    textAlign: "center",
  },
  pressed: {
    opacity: 0.72,
  },
});
