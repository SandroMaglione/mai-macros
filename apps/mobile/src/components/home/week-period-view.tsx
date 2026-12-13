import { ConnectionHint } from "@/components/home/connection-hint";
import { HomeScreen } from "@/components/home/home-screen";
import { WeekCaloriesChart } from "@/components/home/period-charts";
import {
  AttentionCard,
  LegendDash,
  PeriodEmpty,
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
  SectionLink,
  Stat,
  StatPair,
  TextAction,
  periodStyles,
} from "@/components/home/period-ui";
import { Button } from "@/components/ui/button";
import { DateStepper } from "@/components/ui/date-stepper";
import { ItemRow } from "@/components/ui/item-row";
import { Notice } from "@/components/ui/notice";
import { useMachine } from "@/hooks/use-machine";
import { shiftDateKey } from "@/lib/date-keys";
import {
  openDay,
  openHomePeriod,
  openPeriodDetails,
} from "@/lib/home-navigation";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  dayCountLabel,
  formatDateRange,
  formatKcal,
  formatSignedKilograms,
  formatWeekday,
  formatWeekdayShort,
  offTargetLabel,
  periodNutrientLabels,
} from "@/lib/period-labels";
import { TodayMachine } from "@/machines/today-machine";
import {
  WeekPeriodEvents,
  WeekPeriodMachine,
  WeekPeriodStates,
} from "@/machines/week-period-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import { Array, Option, Schema } from "effect";
import { router, useFocusEffect } from "expo-router";
import { CalendarDays, CircleAlert } from "lucide-react-native";
import { useCallback } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

export function WeekPeriodRoute({
  dateKey,
  todayDateKey,
}: {
  readonly dateKey: Domain.DateKey | null;
  readonly todayDateKey: Domain.DateKey;
}) {
  const [today] = useMachine(() =>
    InsightsMachineAtoms.make(TodayMachine, { dateKey: todayDateKey })
  );
  const currentToday = today.value.dateKey;
  const anchorDateKey = dateKey ?? currentToday;

  return (
    <WeekPeriodScreen
      anchorDateKey={anchorDateKey}
      key={`${anchorDateKey}:${currentToday}`}
      todayDateKey={currentToday}
    />
  );
}

function WeekPeriodScreen({
  anchorDateKey,
  todayDateKey,
}: {
  readonly anchorDateKey: Domain.DateKey;
  readonly todayDateKey: Domain.DateKey;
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
  const shownDateKey = Schema.decodeOption(Domain.DateKey)(
    shiftDateKey({
      dateKey: snapshot.value.anchorDateKey,
      days: weekOffset * 7,
    })
  ).pipe(Option.getOrElse(() => snapshot.value.anchorDateKey));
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
  const includesToday =
    ready !== null &&
    ready.summary.startDateKey <= todayDateKey &&
    todayDateKey <= ready.summary.endDateKey;

  return (
    <HomeScreen anchorDateKey={shownDateKey} period="week">
      <DateStepper
        accessibilityHint={includesToday ? undefined : "Goes to this week"}
        label={
          ready === null
            ? "Week"
            : formatDateRange({
                endDateKey: ready.summary.endDateKey,
                startDateKey: ready.summary.startDateKey,
              })
        }
        nextLabel="Next week"
        onNext={() => {
          send(WeekPeriodEvents.NextWeek());
        }}
        onPressLabel={() => {
          if (!includesToday) {
            openHomePeriod({ anchorDateKey: todayDateKey, period: "week" });
          }
        }}
        onPrevious={() => {
          send(WeekPeriodEvents.PreviousWeek());
        }}
        previousLabel="Previous week"
      />
      {ready !== null ? (
        <>
          <ConnectionHint />
          <WeekPeriodContent
            markingDateKey={markingDateKey}
            notice={ready.notice}
            onMarkFasting={(dateKey) => {
              send(WeekPeriodEvents.MarkFasting({ dateKey }));
            }}
            summary={ready.summary}
          />
        </>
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
    </HomeScreen>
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
  const accounting = summary.dayAccounting;
  const weight = summary.weight;
  const range = {
    endDateKey: summary.endDateKey,
    startDateKey: summary.startDateKey,
  };
  const targets = summary.days.flatMap((day) =>
    day.nutrients.energyKcal.target === null
      ? []
      : [Math.round(day.nutrients.energyKcal.target)]
  );
  const hasAnything =
    accounting.daysWithEntries > 0 ||
    accounting.fastingDayCount > 0 ||
    accounting.notRecordedDayCount > 0 ||
    weight.weighInCount > 0;

  if (!hasAnything) {
    const started = accounting.elapsedDayCount > 0;

    return (
      <PeriodEmpty
        action={
          accounting.includesToday ? (
            <Button
              onPress={() => {
                router.replace("/");
              }}
              variant="secondary"
            >
              Log today
            </Button>
          ) : undefined
        }
        icon={CalendarDays}
        message={
          started
            ? "No food, fasting days or weigh-ins were recorded in these seven days."
            : "This week has not started yet."
        }
        title={started ? "Nothing logged this week" : "Nothing here yet"}
      />
    );
  }

  const notes = [
    summary.days.some((day) => day.isInProgress)
      ? "Outlined bar is today so far."
      : null,
    summary.days.some(
      (day) => day.isCounted && day.nutrients.energyKcal.estimatedValue > 0
    )
      ? "Faded part is estimated."
      : null,
  ].filter((note): note is string => note !== null);
  const offTarget = summary.needsAttention.repeatedOffTarget;

  return (
    <>
      {notice === null ? null : (
        <Notice message={notice} style={styles.notice} tone="danger" />
      )}

      <WeekLead energy={energy} countedDayCount={accounting.countedDayCount} />

      <SectionLink
        accessibilityHint="Opens calories for this week, day by day"
        aside={Array.match(targets, {
          onEmpty: () => undefined,
          onNonEmpty: (values) => (
            <LegendDash
              label={
                values.every((value) => value === values[0])
                  ? `${formatKcal({ value: values[0] })} target`
                  : "Daily target"
              }
            />
          ),
        })}
        onPress={() => {
          openPeriodDetails({ ...range, from: "Week", tab: "nutrition" });
        }}
        title="Daily kcal"
      />
      <WeekCaloriesChart
        days={summary.days}
        onSelectDay={(dateKey) => {
          openDay({ dateKey });
        }}
      />
      {Array.isReadonlyArrayNonEmpty(notes) ? (
        <Text style={[periodStyles.caption, styles.notes]}>
          {notes.join(" ")}
        </Text>
      ) : null}

      <View style={styles.summary}>
        <StatPair>
          <Stat
            accessibilityHint="Opens calories and nutrients for this week"
            label="Days logged"
            onPress={() => {
              openPeriodDetails({ ...range, from: "Week", tab: "nutrition" });
            }}
            value={`${accounting.loggedDayCount} of ${accounting.elapsedDayCount}`}
          />
          <Stat
            accessibilityHint="Opens the weight trend for this week"
            label="Weight trend"
            onPress={() => {
              openPeriodDetails({ ...range, from: "Week", tab: "weight" });
            }}
            tone={
              weight.changeKilograms === null || weight.weighInCount < 2
                ? "muted"
                : "default"
            }
            value={
              weight.changeKilograms === null || weight.weighInCount < 2
                ? weight.weighInCount === 0
                  ? "No weigh-ins"
                  : "Too few"
                : `${formatSignedKilograms({ value: weight.changeKilograms })} kg`
            }
          />
        </StatPair>
      </View>

      <UnrecordedDays
        markingDateKey={markingDateKey}
        onMarkFasting={onMarkFasting}
        unrecordedDays={summary.needsAttention.unrecordedDays}
      />

      <View style={styles.more}>
        <ItemRow
          accessibilityHint="Opens averages, nutrients, top foods and spending for this week"
          accessibilityLabel="Nutrients, foods and spending"
          detail={
            offTarget[0] === undefined
              ? "Averages, top foods and cost"
              : `${periodNutrientLabels[offTarget[0].nutrientName]}: ${offTargetLabel({ item: offTarget[0] }).toLowerCase()}${offTarget.length > 1 ? ` · ${offTarget.length - 1} more` : ""}`
          }
          divider
          onPress={() => {
            openPeriodDetails({ ...range, from: "Week", tab: "nutrition" });
          }}
          title="Nutrients, foods and spending"
          value={null}
        />
      </View>
    </>
  );
}

function WeekLead({
  countedDayCount,
  energy,
}: {
  readonly countedDayCount: number;
  readonly energy: PeriodSummary.PeriodNutrientSummary;
}) {
  if (energy.evaluatedDayCount > 0) {
    return (
      <View
        accessible
        accessibilityLabel={`${energy.onTargetDayCount} of ${dayCountLabel({ count: energy.evaluatedDayCount })} on calorie target`}
        style={styles.lead}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={[
            styles.leadValue,
            energy.onTargetDayCount === 0 ? styles.leadValueNone : null,
          ]}
        >
          {energy.onTargetDayCount}
          <Text style={styles.leadOf}> / {energy.evaluatedDayCount}</Text>
        </Text>
        <Text style={styles.leadLabel}>
          {energy.evaluatedDayCount === 1 ? "day on target" : "days on target"}
        </Text>
      </View>
    );
  }

  if (energy.average !== null) {
    return (
      <View style={styles.lead}>
        <Text maxFontSizeMultiplier={1.3} style={styles.leadValuePlain}>
          {formatKcal({ value: energy.average })}
          <Text style={styles.leadOf}> kcal</Text>
        </Text>
        <Text style={styles.leadLabel}>
          {`a day, average of ${dayCountLabel({ count: energy.dayCount })}`}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.lead}>
      <Text style={styles.leadEmptyTitle}>
        {countedDayCount === 0 ? "No complete day yet" : "Calories not known"}
      </Text>
      <Text style={styles.leadEmptyMessage}>
        {countedDayCount === 0
          ? "A day counts once it is over and has food logged."
          : "Some foods on these days have no calories."}
      </Text>
    </View>
  );
}

function UnrecordedDays({
  markingDateKey,
  onMarkFasting,
  unrecordedDays,
}: {
  readonly markingDateKey: Domain.DateKey | null;
  readonly onMarkFasting: (dateKey: Domain.DateKey) => void;
  readonly unrecordedDays: readonly PeriodSummary.UnrecordedDay[];
}) {
  const [first] = unrecordedDays;

  if (first === undefined) {
    return null;
  }

  if (unrecordedDays.length > 2) {
    return (
      <View style={styles.attention}>
        <AttentionCard
          accessibilityHint={`Opens ${formatWeekday({ dateKey: first.dateKey })}`}
          detail={unrecordedDays
            .map((day) => formatWeekdayShort({ dateKey: day.dateKey }))
            .join(", ")}
          icon={CircleAlert}
          onPress={() => {
            openDay({ dateKey: first.dateKey });
          }}
          title={`${unrecordedDays.length} days with nothing recorded`}
        />
      </View>
    );
  }

  return (
    <View style={styles.attention}>
      {unrecordedDays.map((day) => {
        const weekday = formatWeekday({ dateKey: day.dateKey });

        return (
          <AttentionCard
            accessibilityHint={`Opens ${weekday} to fill it in`}
            action={
              <TextAction
                accessibilityLabel={`Mark ${weekday} as fasting`}
                disabled={markingDateKey !== null}
                label={markingDateKey === day.dateKey ? "Marking…" : "Fasting"}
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
                tone="warm"
              />
            }
            detail={
              day.state === "absent"
                ? "Nothing recorded"
                : "Opened, nothing logged"
            }
            icon={CircleAlert}
            key={day.dateKey}
            onPress={() => {
              openDay({ dateKey: day.dateKey });
            }}
            title={weekday}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    marginTop: spacing.sm,
  },
  lead: {
    alignItems: "center",
    gap: spacing.xxs,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xxl,
  },
  leadValue: {
    ...textStyle.display,
    color: color.ok,
    fontSize: textStyle.display.fontSize + 2,
  },
  leadValueNone: {
    color: color.text,
  },
  leadValuePlain: {
    ...textStyle.display,
  },
  leadOf: {
    ...textStyle.title,
    color: color.textMuted,
    fontWeight: textStyle.body.fontWeight,
  },
  leadLabel: {
    ...textStyle.heading,
  },
  leadEmptyTitle: {
    ...textStyle.title2,
    textAlign: "center",
  },
  leadEmptyMessage: {
    ...textStyle.small,
    textAlign: "center",
  },
  notes: {
    marginTop: spacing.md,
    textAlign: "center",
  },
  summary: {
    marginTop: spacing.section,
    marginBottom: spacing.section,
  },
  attention: {
    gap: spacing.md,
  },
  more: {
    marginTop: spacing.lg,
  },
});
