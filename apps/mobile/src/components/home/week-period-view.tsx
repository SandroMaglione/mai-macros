import { WeekCaloriesChart } from "@/components/home/period-charts";
import { PeriodSwitch } from "@/components/home/period-switch";
import {
  Caption,
  Card,
  CardHeader,
  DetailLinks,
  HeaderIconButton,
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
  PeriodScreen,
  periodStyles,
  StatTile,
  TileRow,
  ValueRow,
} from "@/components/home/period-ui";
import { Notice } from "@/components/ui/notice";
import { PillButton } from "@/components/ui/pill-button";
import { useMachine } from "@/hooks/use-machine";
import { shiftDateKey } from "@/lib/date-keys";
import { formatNumber } from "@/lib/format";
import { openDay, openPeriodDetails } from "@/lib/home-navigation";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  dayCountLabel,
  formatDateRange,
  formatKcal,
  formatKilograms,
  formatPercent,
  formatSignedKilograms,
  formatWeekday,
  loggedDaysLabel,
  offTargetLabel,
  periodNutrientLabels,
} from "@/lib/period-labels";
import {
  WeekPeriodEvents,
  WeekPeriodMachine,
  WeekPeriodStates,
} from "@/machines/week-period-machine";
import { color, spacing } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import { Array, Option } from "effect";
import { useFocusEffect } from "expo-router";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useCallback } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

export function WeekPeriodRoute({
  anchorDateKey,
}: {
  readonly anchorDateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(WeekPeriodMachine, { anchorDateKey })
  );
  useFocusEffect(
    useCallback(() => {
      send(WeekPeriodEvents.Refresh());
    }, [send])
  );
  const weekOffset = WeekPeriodStates.get(snapshot, "Week").pipe(
    Option.map((week) => week.weekOffset),
    Option.getOrElse(() => 0)
  );
  const shownDateKey = shiftDateKey({
    dateKey: snapshot.value.anchorDateKey,
    days: weekOffset * 7,
  });
  const ready = WeekPeriodStates.get(snapshot, "Week.Ready").pipe(
    Option.getOrNull
  );
  const failed = WeekPeriodStates.get(snapshot, "Week.Failed").pipe(
    Option.getOrNull
  );
  const markingDateKey = WeekPeriodStates.get(
    snapshot,
    "Week.Ready.MarkingFasting"
  ).pipe(
    Option.map((state) => state.dateKey),
    Option.getOrNull
  );

  return (
    <PeriodScreen
      above={<PeriodSwitch anchorDateKey={shownDateKey} selected="week" />}
      bottomDateKey={snapshot.value.anchorDateKey}
      center={
        <Text numberOfLines={1} style={periodStyles.headerTitle}>
          {ready === null
            ? " "
            : formatDateRange({
                endDateKey: ready.summary.endDateKey,
                startDateKey: ready.summary.startDateKey,
              })}
        </Text>
      }
      leading={
        <HeaderIconButton
          accessibilityLabel="Previous week"
          icon={ChevronLeft}
          onPress={() => {
            send(WeekPeriodEvents.PreviousWeek());
          }}
        />
      }
      trailing={
        <HeaderIconButton
          accessibilityLabel="Next week"
          icon={ChevronRight}
          onPress={() => {
            send(WeekPeriodEvents.NextWeek());
          }}
        />
      }
    >
      {ready !== null ? (
        <WeekPeriodContent
          markingDateKey={markingDateKey}
          notice={ready.notice}
          onMarkFasting={(dateKey) => {
            send(WeekPeriodEvents.MarkFasting({ dateKey }));
          }}
          summary={ready.summary}
        />
      ) : failed !== null ? (
        <PeriodFailed
          message={failed.message}
          onRetry={() => {
            send(WeekPeriodEvents.Refresh());
          }}
        />
      ) : WeekPeriodStates.matches(snapshot, "Week.NoPlans") ? (
        <PeriodNoPlans dateKey={shownDateKey} />
      ) : (
        <PeriodLoading message="Loading the week" />
      )}
    </PeriodScreen>
  );
}

function WeekPeriodContent({
  markingDateKey,
  notice,
  onMarkFasting,
  summary,
}: {
  readonly markingDateKey: Domain.DateKey | null;
  readonly notice: string | null;
  readonly onMarkFasting: (dateKey: Domain.DateKey) => void;
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  const energy = summary.nutrients.energyKcal;
  const protein = summary.nutrients.proteinGrams;
  const accounting = summary.dayAccounting;
  const weight = summary.weight;
  const hasEstimated = summary.days.some(
    (day) => day.isCounted && day.nutrients.energyKcal.estimatedValue > 0
  );
  const hasMissing = summary.days.some(
    (day) =>
      day.timing === "past" &&
      (day.state === "absent" ||
        day.state === "eating-without-entries" ||
        day.state === "not-recorded")
  );
  const chartNotes = [
    accounting.lastDayInProgress || summary.days.some((day) => day.isInProgress)
      ? "Outlined bar is today, still in progress."
      : null,
    hasEstimated ? "Faded part is estimated." : null,
    hasMissing ? "? is a day with nothing recorded." : null,
  ].filter((note): note is string => note !== null);

  return (
    <>
      {notice === null ? null : <Notice message={notice} tone="danger" />}

      <TileRow>
        <StatTile
          caption={energy.average === null ? "no complete days" : "kcal / day"}
          label="Intake"
          onPress={() => {
            openPeriodDetails({
              endDateKey: summary.endDateKey,
              startDateKey: summary.startDateKey,
              tab: "nutrition",
            });
          }}
          value={
            energy.average === null
              ? "–"
              : formatKcal({ value: energy.average })
          }
        />
        <StatTile
          caption={
            protein.averageTarget === null
              ? "no target"
              : `target ${formatNumber({ maximumFractionDigits: 0, value: protein.averageTarget })}`
          }
          label="Protein"
          onPress={() => {
            openPeriodDetails({
              endDateKey: summary.endDateKey,
              startDateKey: summary.startDateKey,
              tab: "nutrition",
            });
          }}
          value={
            protein.average === null
              ? "–"
              : `${formatNumber({ maximumFractionDigits: 0, value: protein.average })} g`
          }
        />
        <StatTile
          caption={
            weight.changeKilograms === null || weight.weighInCount === 0
              ? "no weigh-ins"
              : `${formatSignedKilograms({ value: weight.changeKilograms })} kg trend`
          }
          label="Weight"
          onPress={() => {
            openPeriodDetails({
              endDateKey: summary.endDateKey,
              startDateKey: summary.startDateKey,
              tab: "weight",
            });
          }}
          value={
            weight.end === null
              ? "–"
              : formatKilograms({ value: weight.end.weightKilograms })
          }
        />
      </TileRow>

      <Card>
        <CardHeader
          asideMuted={`${accounting.countedDayCount} complete ${accounting.countedDayCount === 1 ? "day" : "days"}`}
          title="Calories per day"
        />
        <WeekCaloriesChart
          days={summary.days}
          onSelectDay={(dateKey) => {
            openDay({ dateKey });
          }}
        />
        {Array.isReadonlyArrayNonEmpty(chartNotes) ? (
          <Caption>{chartNotes.join(" ")}</Caption>
        ) : null}
      </Card>

      <Card>
        <ValueRow
          first
          label="On target"
          marker={<Text style={styles.okMarker}>✓ </Text>}
          value={`${energy.onTargetDayCount} of ${dayCountLabel({ count: accounting.countedDayCount })}`}
        />
        <ValueRow
          label="Logged"
          value={loggedDaysLabel({ dayAccounting: accounting })}
        />
        <ValueRow
          label="Estimated share"
          value={
            energy.estimatedShare === null
              ? "–"
              : `${formatPercent({ share: energy.estimatedShare })} of kcal`
          }
        />
      </Card>

      <NeedsAttention
        markingDateKey={markingDateKey}
        needsAttention={summary.needsAttention}
        onMarkFasting={onMarkFasting}
        onOpenNutrient={() => {
          openPeriodDetails({
            endDateKey: summary.endDateKey,
            startDateKey: summary.startDateKey,
            tab: "nutrition",
          });
        }}
      />

      <DetailLinks
        endDateKey={summary.endDateKey}
        startDateKey={summary.startDateKey}
      />
    </>
  );
}

function NeedsAttention({
  markingDateKey,
  needsAttention,
  onMarkFasting,
  onOpenNutrient,
}: {
  readonly markingDateKey: Domain.DateKey | null;
  readonly needsAttention: PeriodSummary.PeriodNeedsAttention;
  readonly onMarkFasting: (dateKey: Domain.DateKey) => void;
  readonly onOpenNutrient: () => void;
}) {
  if (
    !Array.isReadonlyArrayNonEmpty(needsAttention.unrecordedDays) &&
    !Array.isReadonlyArrayNonEmpty(needsAttention.repeatedOffTarget)
  ) {
    return null;
  }

  return (
    <Card>
      <Text style={periodStyles.sectionLabel}>Needs attention</Text>
      {needsAttention.unrecordedDays.map((day) => {
        const weekday = formatWeekday({ dateKey: day.dateKey });

        return (
          <View
            key={day.dateKey}
            style={[styles.attentionRow, periodStyles.divider]}
          >
            <View style={styles.attentionCopy}>
              <Text style={periodStyles.rowTitle}>{weekday}</Text>
              <Text style={periodStyles.mutedSmall}>
                {day.state === "absent"
                  ? "Nothing recorded"
                  : "Opened, nothing logged"}
              </Text>
            </View>
            <PillButton
              accessibilityLabel={`Mark ${weekday} as fasting`}
              disabled={markingDateKey !== null}
              label="Fasting"
              loading={markingDateKey === day.dateKey}
              onPress={() => {
                Alert.alert(
                  `Mark ${weekday} as fasting?`,
                  "The day will be left out of averages, trends and insights. You can still add food to it later.",
                  [
                    { style: "cancel", text: "Cancel" },
                    {
                      onPress: () => {
                        onMarkFasting(day.dateKey);
                      },
                      text: "Mark fasting",
                    },
                  ]
                );
              }}
            />
            <PillButton
              accessibilityLabel={`Fill in ${weekday}`}
              label="Fill in"
              onPress={() => {
                openDay({ dateKey: day.dateKey });
              }}
              variant="primary"
            />
          </View>
        );
      })}
      {needsAttention.repeatedOffTarget.map((item) => {
        const above = item.days.some((day) => day.status === "above");

        return (
          <Pressable
            accessibilityHint="Opens nutrient trends for this week"
            accessibilityLabel={`${periodNutrientLabels[item.nutrientName]}, ${offTargetLabel({ item })} days`}
            accessibilityRole="button"
            key={item.nutrientName}
            onPress={onOpenNutrient}
            style={({ pressed }) => [
              styles.attentionRow,
              periodStyles.divider,
              pressed ? periodStyles.pressed : null,
            ]}
          >
            <View style={styles.attentionCopy}>
              <Text style={periodStyles.rowTitle}>
                <Text style={above ? styles.overMarker : styles.underMarker}>
                  {above ? "▲ " : "▼ "}
                </Text>
                {periodNutrientLabels[item.nutrientName]}
              </Text>
              <Text style={periodStyles.mutedSmall}>
                {offTargetLabel({ item })} counted days
              </Text>
            </View>
            <ChevronRight color={color.textMuted} size={16} />
          </Pressable>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  attentionRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  attentionCopy: {
    minWidth: 0,
    flex: 1,
    gap: 2,
  },
  okMarker: {
    color: color.targetReached,
  },
  overMarker: {
    color: color.targetExceeded,
  },
  underMarker: {
    color: color.warningText,
  },
});
