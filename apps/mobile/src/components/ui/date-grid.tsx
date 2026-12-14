import { IconButton } from "@/components/ui/icon-button";
import { mondayFirstMonthGrid } from "@/lib/date-keys";
import { fullDateLabel, monthTitleLabel } from "@/lib/date-labels";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

const weekdayInitials = [
  { key: "monday", label: "M" },
  { key: "tuesday", label: "T" },
  { key: "wednesday", label: "W" },
  { key: "thursday", label: "T" },
  { key: "friday", label: "F" },
  { key: "saturday", label: "S" },
  { key: "sunday", label: "S" },
] as const;

export function DateGrid({
  monthStartDateKey,
  onNextMonth,
  onPreviousMonth,
  onSelect,
  selectedDateKey,
  todayDateKey,
}: {
  readonly monthStartDateKey: string;
  readonly onNextMonth: () => void;
  readonly onPreviousMonth: () => void;
  readonly onSelect: (dateKey: string) => void;
  readonly selectedDateKey: string;
  readonly todayDateKey: string;
}) {
  const cells = mondayFirstMonthGrid({ monthStartDateKey });

  return (
    <View style={styles.root}>
      <View style={styles.month}>
        <IconButton
          accessibilityLabel="Previous month"
          icon={ChevronLeft}
          onPress={onPreviousMonth}
          size="regular"
          variant="ghost"
        />
        <Text accessibilityRole="header" style={styles.monthLabel}>
          {monthTitleLabel({ dateKey: monthStartDateKey })}
        </Text>
        <IconButton
          accessibilityLabel="Next month"
          icon={ChevronRight}
          onPress={onNextMonth}
          size="regular"
          variant="ghost"
        />
      </View>
      <View style={styles.grid}>
        {weekdayInitials.map((weekday) => (
          <Text key={weekday.key} style={styles.weekday}>
            {weekday.label}
          </Text>
        ))}
        {cells.map((dateKey, index) =>
          dateKey === null ? (
            <View key={`empty-${index}`} style={styles.cell} />
          ) : (
            <Pressable
              accessibilityLabel={fullDateLabel({ dateKey })}
              accessibilityRole="button"
              accessibilityState={{ selected: dateKey === selectedDateKey }}
              key={dateKey}
              onPress={() => {
                onSelect(dateKey);
              }}
              style={({ pressed }) => [
                styles.cell,
                pressed ? styles.pressed : null,
              ]}
            >
              <View
                style={[
                  styles.day,
                  dateKey === todayDateKey ? styles.today : null,
                  dateKey === selectedDateKey ? styles.selected : null,
                ]}
              >
                <Text
                  style={[
                    styles.dayLabel,
                    dateKey === selectedDateKey ? styles.selectedLabel : null,
                  ]}
                >
                  {Number(dateKey.slice(8))}
                </Text>
              </View>
            </Pressable>
          )
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  month: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  monthLabel: {
    ...textStyle.heading,
    minWidth: 0,
    flex: 1,
    textAlign: "center",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: spacing.xs,
  },
  weekday: {
    ...textStyle.caption,
    width: `${100 / 7}%`,
    textAlign: "center",
  },
  cell: {
    width: `${100 / 7}%`,
    minHeight: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  day: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: color.transparent,
    borderRadius: radius.chip,
  },
  today: {
    borderColor: color.controlBorder,
  },
  selected: {
    borderColor: color.primaryHover,
    backgroundColor: color.primarySoft,
  },
  dayLabel: {
    ...textStyle.number,
  },
  selectedLabel: {
    color: color.primaryOnSoft,
  },
  pressed: {
    opacity: 0.72,
  },
});
