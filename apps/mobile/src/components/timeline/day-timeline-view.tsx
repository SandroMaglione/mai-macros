import { IconButton } from "@/components/ui/icon-button";
import { LoadingView } from "@/components/ui/loading-view";
import { RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { useMachine } from "@/hooks/use-machine";
import { shiftDateKey } from "@/lib/date-keys";
import { dayBackLabel, shortDateLabel } from "@/lib/date-labels";
import { dayTimeline, type TimelineItem } from "@/lib/day-timeline";
import { formatNumber } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import { mealEntriesEnergyAmount } from "@/lib/meal-labels";
import {
  DayTimelineEvents,
  DayTimelineMachine,
  type DayTimelineData,
} from "@/machines/day-timeline-machine";
import {
  color,
  dayStatusColor,
  layout,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import { eventTimeText } from "@mai/event-tracking/event-time";
import type * as Domain from "@mai/nutrition/domain";
import { Array } from "effect";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

const TimeColumnWidth = 82;

const RailDotSize = 12;

const PointsPerHour = 48;

const LongGapHours = 4;

const LongGapScale = 0.3;

export function DayTimelineRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(DayTimelineMachine, { dateKey })
  );
  const state = snapshot.state;

  return (
    <Page
      back={{
        label: dayBackLabel({ dateKey }),
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          router.replace({ pathname: "/days/[dateKey]", params: { dateKey } });
        },
      }}
      title={shortDateLabel({ dateKey })}
      titleAction={
        <View style={styles.steps}>
          <IconButton
            accessibilityLabel="Previous day"
            icon={ChevronLeft}
            onPress={() => {
              router.setParams({
                dateKey: shiftDateKey({ dateKey, days: -1 }),
              });
            }}
            variant="ghost"
          />
          <IconButton
            accessibilityLabel="Next day"
            icon={ChevronRight}
            onPress={() => {
              router.setParams({
                dateKey: shiftDateKey({ dateKey, days: 1 }),
              });
            }}
            variant="ghost"
          />
        </View>
      }
    >
      {state.path === "Loading" ? (
        <LoadingView message="Loading the day" />
      ) : state.path === "Failed" ? (
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(DayTimelineEvents.Retry());
          }}
          title="Timeline unavailable"
        />
      ) : (
        <DayTimelineContent data={state.value.data} dateKey={dateKey} />
      )}
    </Page>
  );
}

function DayTimelineContent({
  data,
  dateKey,
}: {
  readonly data: DayTimelineData;
  readonly dateKey: Domain.DateKey;
}) {
  const timeline = dayTimeline({
    dateKey,
    foods: data.foods,
    mealEntries: data.mealEntries,
    plan: data.plan,
    recordableEvents: data.recordableEvents,
    recordedEvents: data.recordedEvents,
  });
  const facts = [
    ...(Array.isReadonlyArrayNonEmpty(data.mealEntries)
      ? [
          {
            key: "energy",
            text: `${mealEntriesEnergyAmount({ foods: data.foods, mealEntries: data.mealEntries })} kcal`,
            tint: color.nutritionEnergy,
          },
        ]
      : []),
    ...(data.weight === null
      ? []
      : [
          {
            key: "weight",
            text: `${formatNumber({ maximumFractionDigits: 2, value: data.weight.weightKilograms })} kg`,
            tint: color.weightTrend,
          },
        ]),
    ...(data.mode === "eating"
      ? []
      : [
          {
            key: "mode",
            text: data.mode === "fasting" ? "Fasting" : "Not recorded",
            tint:
              data.mode === "fasting"
                ? dayStatusColor.fasting
                : dayStatusColor.notRecorded,
          },
        ]),
  ];
  const empty =
    !Array.isReadonlyArrayNonEmpty(timeline.timed) &&
    !Array.isReadonlyArrayNonEmpty(timeline.untimed);

  return (
    <View style={styles.content}>
      {Array.isReadonlyArrayNonEmpty(facts) ||
      Array.isReadonlyArrayNonEmpty(timeline.periods) ? (
        <View style={styles.summary}>
          {Array.isReadonlyArrayNonEmpty(facts) ? (
            <View style={styles.facts}>
              {facts.map((fact) => (
                <Text
                  key={fact.key}
                  style={[styles.fact, { color: fact.tint }]}
                >
                  {fact.text}
                </Text>
              ))}
            </View>
          ) : null}
          {timeline.periods.map((period) => (
            <Pressable
              accessibilityHint="Opens the tracker"
              accessibilityRole="button"
              key={period.key}
              onPress={() => {
                router.push({
                  pathname: "/events",
                  params: { tracker: period.tracker.id },
                });
              }}
              style={({ pressed }) => [
                styles.period,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text numberOfLines={2} style={styles.periodText}>
                {period.tracker.emoji}
                {"  "}
                <Text style={{ color: period.tint }}>
                  {period.tracker.name}
                </Text>
                {period.text === "" ? "" : `  ${period.text}`}
              </Text>
              <Text style={styles.periodDates}>{period.dates}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {empty ? <Text style={styles.empty}>Nothing recorded</Text> : null}

      {Array.isReadonlyArrayNonEmpty(timeline.timed) ? (
        <View>
          {timeline.timed.map(({ item, minutesToNext }) => (
            <TimelineRow
              dateKey={dateKey}
              item={item}
              key={item.key}
              minutesToNext={minutesToNext}
              time={eventTimeText(item.time)}
            />
          ))}
        </View>
      ) : null}

      {Array.isReadonlyArrayNonEmpty(timeline.untimed) ? (
        <View>
          {Array.isReadonlyArrayNonEmpty(timeline.timed) ? (
            <Text accessibilityRole="header" style={styles.untimedTitle}>
              No time
            </Text>
          ) : null}
          {timeline.untimed.map((item) => (
            <TimelineRow
              dateKey={dateKey}
              item={item}
              key={item.key}
              minutesToNext={null}
              time={null}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function TimelineRow({
  dateKey,
  item,
  minutesToNext,
  time,
}: {
  readonly dateKey: Domain.DateKey;
  readonly item: TimelineItem;
  readonly minutesToNext: number | null;
  readonly time: string | null;
}) {
  const hoursToNext = (minutesToNext ?? 0) / 60;
  const tint = item._tag === "Meal" ? color.nutritionEnergy : item.tint;
  const title = item._tag === "Meal" ? item.title : item.tracker.name;
  const value = item._tag === "Meal" ? `${item.energy} kcal` : item.value;

  return (
    <View
      style={[
        styles.entry,
        minutesToNext === null
          ? null
          : {
              minHeight:
                PointsPerHour *
                (Math.min(hoursToNext, LongGapHours) +
                  Math.max(hoursToNext - LongGapHours, 0) * LongGapScale),
            },
      ]}
    >
      {minutesToNext === null ? null : <View style={styles.line} />}
      <Pressable
        accessibilityHint={
          item._tag === "Meal" ? "Opens the meal" : "Opens the tracker"
        }
        accessibilityRole="button"
        onPress={() => {
          if (item._tag === "Meal") {
            router.push({
              pathname: "/days/[dateKey]/meals/[meal]",
              params: { dateKey, meal: item.mealId },
            });
            return;
          }

          router.push({
            pathname: "/events",
            params: { tracker: item.tracker.id },
          });
        }}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      >
        {time === null ? null : (
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            numberOfLines={1}
            style={styles.time}
          >
            {time}
          </Text>
        )}
        <View style={styles.rail}>
          <View style={[styles.dot, { backgroundColor: tint }]} />
        </View>
        <View style={styles.body}>
          <View style={styles.heading}>
            <Text numberOfLines={1} style={styles.title}>
              {item._tag === "Meal" ? title : `${item.tracker.emoji}  ${title}`}
            </Text>
            {value === "" ? null : (
              <Text style={[styles.value, { color: tint }]}>{value}</Text>
            )}
          </View>
          {item._tag === "Tracker" ? (
            item.text === "" ? null : (
              <Text style={styles.detail}>{item.text}</Text>
            )
          ) : (
            item.lines.map((line) => (
              <View key={line.id} style={styles.food}>
                <Text numberOfLines={1} style={styles.foodName}>
                  {line.name}
                </Text>
                <Text numberOfLines={1} style={styles.foodAmount}>
                  {line.amount}
                </Text>
              </View>
            ))
          )}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  steps: {
    flexShrink: 0,
    flexDirection: "row",
  },
  content: {
    gap: spacing.section,
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.xxl,
    rowGap: spacing.sm,
  },
  fact: {
    ...textStyle.heading,
    fontVariant: ["tabular-nums"],
  },
  summary: {
    gap: spacing.sm,
  },
  period: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  periodText: {
    ...textStyle.small,
    minWidth: 0,
    flex: 1,
  },
  periodDates: {
    ...textStyle.caption,
    flexShrink: 0,
    color: color.textSubtle,
  },
  title: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flexShrink: 1,
  },
  detail: {
    ...textStyle.small,
  },
  empty: {
    ...textStyle.small,
    color: color.textSubtle,
  },
  untimedTitle: {
    ...textStyle.caption,
    color: color.textSubtle,
    marginBottom: spacing.lg,
  },
  row: {
    flexDirection: "row",
    gap: spacing.md,
  },
  time: {
    ...textStyle.number,
    width: TimeColumnWidth,
    color: color.textMuted,
  },
  rail: {
    width: RailDotSize,
    alignItems: "center",
  },
  dot: {
    width: RailDotSize,
    height: RailDotSize,
    marginTop: spacing.xs + 1,
    borderRadius: radius.pill,
  },
  entry: {
    paddingBottom: spacing.lg,
  },
  line: {
    position: "absolute",
    top: spacing.xs + 1 + RailDotSize + spacing.xs,
    bottom: 0,
    left: TimeColumnWidth + spacing.md + RailDotSize / 2 - 1,
    width: 2,
    borderRadius: radius.pill,
    backgroundColor: color.hairline,
  },
  body: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs + 2,
  },
  heading: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  value: {
    ...textStyle.number,
    flexShrink: 0,
  },
  food: {
    flexDirection: "row",
    gap: spacing.md,
  },
  foodName: {
    ...textStyle.small,
    minWidth: 0,
    flex: 1,
  },
  foodAmount: {
    ...textStyle.small,
    maxWidth: "45%",
    flexShrink: 0,
    color: color.textSubtle,
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.72,
  },
});
