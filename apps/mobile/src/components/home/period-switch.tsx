import { type HomePeriod, openHomePeriod } from "@/lib/home-navigation";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import { Pressable, StyleSheet, Text, View } from "react-native";

const periods = [
  { label: "Today", period: "today" },
  { label: "Week", period: "week" },
  { label: "Month", period: "month" },
] as const satisfies readonly {
  readonly label: string;
  readonly period: HomePeriod;
}[];

export function PeriodSwitch({
  anchorDateKey,
  selected,
}: {
  readonly anchorDateKey: string;
  readonly selected: HomePeriod;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.root}>
      {periods.map(({ label, period }) => {
        const active = period === selected;

        return (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            key={period}
            onPress={() => {
              if (!active) openHomePeriod({ anchorDateKey, period });
            }}
            style={({ pressed }) => [
              styles.segment,
              active ? styles.segmentActive : null,
              pressed && !active ? styles.pressed : null,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.label, active ? styles.labelActive : null]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: "row",
    borderRadius: radius.pill,
    backgroundColor: color.surface,
    padding: 3,
  },
  segment: {
    minHeight: 34,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
  },
  segmentActive: {
    backgroundColor: color.surfaceRaised,
  },
  label: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  labelActive: {
    color: color.text,
  },
  pressed: {
    opacity: 0.82,
  },
});
