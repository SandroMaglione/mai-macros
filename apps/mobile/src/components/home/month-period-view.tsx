import { ConnectionHint } from "@/components/home/connection-hint";
import { HomeScreen } from "@/components/home/home-screen";
import { TextAction } from "@/components/ui/text-action";
import { PeriodNavigator } from "@/components/home/period-navigator";
import { DateAxis, TrendAreaChart } from "@/components/home/period-charts";
import {
  BigValue,
  LegendDash,
  PeriodEmpty,
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
  SectionLink,
  WeightDelta,
  periodStyles,
} from "@/components/home/period-ui";
import { InputSelect } from "@/components/ui/input-select";
import { useMachine } from "@/hooks/use-machine";
import { openMaintenance, openPeriodDetails } from "@/lib/home-navigation";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  formatDateRange,
  formatDayMonth,
  formatKcal,
  formatKilograms,
  formatSignedKilograms,
  maintenanceRefusalShortText,
} from "@/lib/period-labels";
import {
  latestIntakeAverage,
  MonthPeriodEvents,
  MonthPeriodMachine,
  MonthPeriodStates,
  type MonthPeriodView,
  type MonthRangeDayCount,
} from "@/machines/month-period-machine";
import { TodayMachine } from "@/machines/today-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import { Array, HashMap, Option } from "effect";
import { useFocusEffect } from "expo-router";
import { CalendarRange, ChevronRight } from "lucide-react-native";
import { useCallback } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

const rangeOptions = [
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
  { label: "1 year", value: "365" },
] as const;

const _rangeDayCounts = {
  "30": 30,
  "90": 90,
  "365": 365,
} as const satisfies Record<
  (typeof rangeOptions)[number]["value"],
  MonthRangeDayCount
>;

export function MonthPeriodRoute({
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

  return (
    <MonthPeriodScreen
      anchorDateKey={dateKey ?? currentToday}
      key={currentToday}
    />
  );
}

function MonthPeriodScreen({
  anchorDateKey,
}: {
  readonly anchorDateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(MonthPeriodMachine, { rangeDayCount: 30 })
  );
  useFocusEffect(
    useCallback(() => {
      send(MonthPeriodEvents.Refresh());
    }, [send])
  );
  const rangeDayCount = MonthPeriodStates.get(snapshot, "Range").pipe(
    Option.map((range) => range.rangeDayCount),
    Option.getOrElse((): MonthRangeDayCount => 30)
  );
  const ready = MonthPeriodStates.get(snapshot, "Range.Ready").pipe(
    Option.getOrNull
  );
  const failed = MonthPeriodStates.get(snapshot, "Range.Failed").pipe(
    Option.getOrNull
  );

  return (
    <HomeScreen
      anchorDateKey={anchorDateKey}
      header={
        <PeriodNavigator
          anchorDateKey={anchorDateKey}
          detail={
            ready === null
              ? undefined
              : formatDateRange({
                  endDateKey: ready.view.summary.endDateKey,
                  startDateKey: ready.view.summary.startDateKey,
                })
          }
          period="month"
          title="Month"
          trailing={
            <InputSelect
              onSelect={(value) => {
                send(
                  MonthPeriodEvents.SelectRange({
                    rangeDayCount: _rangeDayCounts[value],
                  })
                );
              }}
              options={rangeOptions}
              selectedValue={
                rangeDayCount === 365
                  ? "365"
                  : rangeDayCount === 90
                    ? "90"
                    : "30"
              }
              title="Show the last"
              variant="button"
            />
          }
        />
      }
    >
      {ready !== null ? (
        <>
          <ConnectionHint />
          <MonthPeriodContent rangeDayCount={rangeDayCount} view={ready.view} />
        </>
      ) : failed !== null ? (
        <PeriodFailed
          message={failed.message}
          onRetry={() => {
            send(MonthPeriodEvents.Refresh());
          }}
        />
      ) : MonthPeriodStates.matches(snapshot, "Range.NoPlans") ? (
        <PeriodNoPlans dateKey={anchorDateKey} />
      ) : (
        <PeriodLoading message="Loading the range" />
      )}
    </HomeScreen>
  );
}

function MonthPeriodContent({
  rangeDayCount,
  view,
}: {
  readonly rangeDayCount: MonthRangeDayCount;
  readonly view: MonthPeriodView;
}) {
  const { intakeAverages, summary } = view;
  const weight = summary.weight;
  const accounting = summary.dayAccounting;
  const range = {
    endDateKey: summary.endDateKey,
    startDateKey: summary.startDateKey,
  };
  const rangeLabel = rangeDayCount === 365 ? "year" : `${rangeDayCount} days`;

  if (
    accounting.daysWithEntries === 0 &&
    accounting.fastingDayCount === 0 &&
    weight.weighInCount === 0
  ) {
    return (
      <PeriodEmpty
        icon={CalendarRange}
        message="Log food or a weight and its trend appears here."
        title={`Nothing logged in the last ${rangeLabel}`}
      />
    );
  }

  const dateKeys = summary.days.map((day) => day.dateKey);
  const trend = HashMap.fromIterable(
    weight.trendPoints.map((point): readonly [string, number] => [
      point.dateKey,
      point.weightKilograms,
    ])
  );
  const intake = latestIntakeAverage({ intakeAverages });
  const target =
    summary.days
      .flatMap((day) =>
        day.nutrients.energyKcal.target === null
          ? []
          : [day.nutrients.energyKcal.target]
      )
      .at(-1) ?? null;
  const maintenance = summary.maintenance;

  return (
    <>
      <View style={styles.weight}>
        <SectionLink
          accessibilityHint="Opens every weigh-in and the trend line"
          aside={
            weight.changeKilograms === null ||
            weight.weighInCount < 2 ? undefined : (
              <WeightDelta
                label={`${formatSignedKilograms({ value: weight.changeKilograms })} kg`}
                valueKilograms={weight.changeKilograms}
              />
            )
          }
          onPress={() => {
            openPeriodDetails({ ...range, from: "Month", tab: "weight" });
          }}
          title="Weight trend"
        />
        {weight.end === null ||
        !Array.isReadonlyArrayNonEmpty(weight.trendPoints) ? (
          <View style={styles.noData}>
            <Text style={periodStyles.caption}>
              {`No weigh-ins in the last ${rangeLabel}.`}
            </Text>
            <TextAction
              accessibilityLabel="Add a weight"
              label="Add weight"
              onPress={() => {
                openPeriodDetails({ ...range, from: "Month", tab: "weight" });
              }}
            />
          </View>
        ) : (
          <>
            <BigValue
              accessibilityLabel={`Weight trend ${formatKilograms({ value: weight.end.weightKilograms })} kilograms`}
              unit="kg"
              value={formatKilograms({ value: weight.end.weightKilograms })}
            />
            <TrendAreaChart
              domainPadding={0.2}
              height={138}
              lineColor={color.cool}
              points={summary.days.map((day) => ({
                dateKey: day.dateKey,
                value: HashMap.get(trend, day.dateKey).pipe(Option.getOrNull),
              }))}
              target={null}
            />
            <DateAxis dateKeys={dateKeys} />
          </>
        )}
      </View>

      <View style={[styles.intake, periodStyles.lined]}>
        <SectionLink
          accessibilityHint="Opens calories day by day"
          aside={<Text style={periodStyles.caption}>7-day average</Text>}
          onPress={() => {
            openPeriodDetails({ ...range, from: "Month", tab: "nutrition" });
          }}
          title="Intake"
        />
        {intake === null ? (
          <Text style={[periodStyles.caption, styles.noData]}>
            {`No complete days in the last ${rangeLabel}.`}
          </Text>
        ) : (
          <>
            <View style={styles.intakeRow}>
              <Text
                accessibilityLabel={`${formatKcal({ value: intake.average })} kilocalories a day, average of the 7 days to ${formatDayMonth({ dateKey: intake.dateKey })}`}
                style={styles.intakeValue}
              >
                {`${formatKcal({ value: intake.average })} kcal/day`}
                {intake.dateKey === summary.endDateKey ? null : (
                  <Text style={periodStyles.caption}>
                    {` to ${formatDayMonth({ dateKey: intake.dateKey })}`}
                  </Text>
                )}
              </Text>
              {target === null ? null : (
                <LegendDash
                  label={`Current target ${formatKcal({ value: target })}`}
                />
              )}
            </View>
            <TrendAreaChart
              domainPadding={60}
              height={96}
              lineColor={color.accent}
              points={intakeAverages.map((point) => ({
                dateKey: point.dateKey,
                value: point.average,
              }))}
              target={target}
            />
          </>
        )}
      </View>

      <Pressable
        accessibilityHint="Opens how the estimate is made and what it needs"
        accessibilityLabel={
          maintenance._tag === "MaintenanceEstimateAvailable"
            ? `Estimated maintenance ${formatKcal({ value: maintenance.maintenanceKcalPerDay })} kilocalories a day`
            : "Estimated maintenance, not yet available"
        }
        accessibilityRole="button"
        onPress={() => {
          openMaintenance({ rangeDayCount });
        }}
        style={({ pressed }) => [
          styles.estimate,
          pressed ? periodStyles.pressed : null,
        ]}
      >
        <View style={styles.estimateHeader}>
          <Text style={styles.estimateTitle}>Estimated maintenance</Text>
          <ChevronRight color={color.textMuted} size={16} strokeWidth={2} />
        </View>
        {maintenance._tag === "MaintenanceEstimateAvailable" ? (
          <>
            <Text maxFontSizeMultiplier={1.3} style={styles.estimateValue}>
              {formatKcal({ value: maintenance.maintenanceKcalPerDay })}
              <Text style={styles.estimateUnit}> kcal/day</Text>
            </Text>
            <Text style={periodStyles.caption}>
              {`${maintenance.intakeDayCount} complete days · ${maintenance.weighInCount} weigh-ins`}
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.estimateValue, styles.estimateMuted]}>
              Not yet
            </Text>
            <Text style={periodStyles.caption}>
              {maintenanceRefusalShortText({ reason: maintenance.reasons[0] })}
              {maintenance.reasons.length > 1
                ? ` · ${maintenance.reasons.length - 1} more`
                : ""}
            </Text>
          </>
        )}
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  weight: {
    gap: spacing.xs,
    marginTop: spacing.xxxl,
    marginBottom: spacing.xxxl,
  },
  noData: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  intake: {
    gap: spacing.sm,
    marginBottom: spacing.xxxl,
  },
  intakeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  intakeValue: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
  estimate: {
    gap: spacing.sm,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    padding: spacing.lg + 2,
  },
  estimateHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  estimateTitle: {
    ...textStyle.bodyStrong,
  },
  estimateValue: {
    ...textStyle.title,
    fontVariant: ["tabular-nums"],
  },
  estimateMuted: {
    color: color.textMuted,
  },
  estimateUnit: {
    ...textStyle.body,
    color: color.textMuted,
  },
});
