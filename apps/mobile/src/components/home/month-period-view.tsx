import {
  IntakeAverageChart,
  WeightTrendChart,
} from "@/components/home/period-charts";
import { PeriodSwitch } from "@/components/home/period-switch";
import {
  Caption,
  Card,
  CardHeader,
  DetailLinks,
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
  PeriodScreen,
  periodStyles,
} from "@/components/home/period-ui";
import { PillButton } from "@/components/ui/pill-button";
import { useMachine } from "@/hooks/use-machine";
import { openPeriodDetails } from "@/lib/home-navigation";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  formatDateRange,
  formatKcal,
  formatPercent,
  formatSignedKilograms,
  loggedDaysLabel,
  maintenanceDerivationText,
  maintenanceRefusalText,
} from "@/lib/period-labels";
import {
  MonthPeriodEvents,
  MonthPeriodMachine,
  MonthPeriodStates,
  type MonthPeriodView,
  type MonthRangeDayCount,
} from "@/machines/month-period-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import { Array, Option } from "effect";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";

const rangeOptions = [
  { label: "30 d", rangeDayCount: 30, spoken: "30 days" },
  { label: "90 d", rangeDayCount: 90, spoken: "90 days" },
  { label: "1 y", rangeDayCount: 365, spoken: "1 year" },
] as const satisfies readonly {
  readonly label: string;
  readonly rangeDayCount: MonthRangeDayCount;
  readonly spoken: string;
}[];

export function MonthPeriodRoute({
  anchorDateKey,
}: {
  readonly anchorDateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(MonthPeriodMachine, { rangeDayCount: 90 })
  );
  useFocusEffect(
    useCallback(() => {
      send(MonthPeriodEvents.Refresh());
    }, [send])
  );
  const rangeDayCount = MonthPeriodStates.get(snapshot, "Range").pipe(
    Option.map((range) => range.rangeDayCount),
    Option.getOrElse((): MonthRangeDayCount => 90)
  );
  const ready = MonthPeriodStates.get(snapshot, "Range.Ready").pipe(
    Option.getOrNull
  );
  const failed = MonthPeriodStates.get(snapshot, "Range.Failed").pipe(
    Option.getOrNull
  );

  return (
    <PeriodScreen
      above={<PeriodSwitch anchorDateKey={anchorDateKey} selected="month" />}
      bottomDateKey={anchorDateKey}
      leading={
        <View accessibilityRole="radiogroup" style={styles.rangeChips}>
          {rangeOptions.map((option) => (
            <PillButton
              accessibilityLabel={option.spoken}
              accessibilityRole="radio"
              accessibilityState={{
                selected: option.rangeDayCount === rangeDayCount,
              }}
              key={option.rangeDayCount}
              label={option.label}
              onPress={() => {
                send(
                  MonthPeriodEvents.SelectRange({
                    rangeDayCount: option.rangeDayCount,
                  })
                );
              }}
              variant={
                option.rangeDayCount === rangeDayCount ? "primary" : "secondary"
              }
            />
          ))}
        </View>
      }
      trailing={
        <Text numberOfLines={1} style={periodStyles.headerMuted}>
          {ready === null
            ? " "
            : formatDateRange({
                endDateKey: ready.view.summary.endDateKey,
                startDateKey: ready.view.summary.startDateKey,
              })}
        </Text>
      }
    >
      {ready !== null ? (
        <MonthPeriodContent view={ready.view} />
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
    </PeriodScreen>
  );
}

function MonthPeriodContent({ view }: { readonly view: MonthPeriodView }) {
  const { intakeAverages, summary } = view;
  const weight = summary.weight;
  const energy = summary.nutrients.energyKcal;
  const hasAverages = intakeAverages.some((point) => point.average !== null);

  return (
    <>
      <Card
        accessibilityLabel={
          weight.changeKilograms === null
            ? "Weight, no trend yet"
            : `Weight, trend ${formatSignedKilograms({ value: weight.changeKilograms })} kilograms`
        }
        onPress={() => {
          openPeriodDetails({
            endDateKey: summary.endDateKey,
            startDateKey: summary.startDateKey,
            tab: "weight",
          });
        }}
      >
        <CardHeader
          aside={
            weight.changeKilograms === null || weight.weighInCount === 0
              ? undefined
              : `${formatSignedKilograms({ value: weight.changeKilograms })} kg`
          }
          asideMuted={
            weight.changeKilograms === null || weight.weighInCount === 0
              ? undefined
              : "trend"
          }
          title="Weight"
        />
        {Array.isReadonlyArrayNonEmpty(weight.weighIns) ? (
          <>
            <WeightTrendChart summary={summary} />
            <Caption>
              Line is the smoothed trend; dots are daily weigh-ins.
              {weight.excludedOutlierCount > 0
                ? ` ${weight.excludedOutlierCount} unusual ${weight.excludedOutlierCount === 1 ? "weigh-in is" : "weigh-ins are"} left out.`
                : ""}
            </Caption>
          </>
        ) : (
          <Caption>No weigh-ins in this range. Tap to add weights.</Caption>
        )}
      </Card>

      <Card
        accessibilityLabel={
          energy.average === null
            ? "Intake, no complete days yet"
            : `Intake, ${formatKcal({ value: energy.average })} kilocalories a day on average`
        }
        onPress={() => {
          openPeriodDetails({
            endDateKey: summary.endDateKey,
            startDateKey: summary.startDateKey,
            tab: "nutrition",
          });
        }}
      >
        <CardHeader
          aside={
            energy.average === null
              ? undefined
              : formatKcal({ value: energy.average })
          }
          asideMuted={energy.average === null ? undefined : "kcal / day"}
          title="Intake, 7-day average"
        />
        {hasAverages ? (
          <>
            <IntakeAverageChart
              intakeAverages={intakeAverages}
              summary={summary}
            />
            <Caption>
              Each point averages the fully logged days in the week up to it.
              The dashed line is your calorie target.
            </Caption>
          </>
        ) : (
          <Caption>No fully logged days in this range yet.</Caption>
        )}
      </Card>

      <MaintenanceCard summary={summary} />

      <DetailLinks
        endDateKey={summary.endDateKey}
        startDateKey={summary.startDateKey}
      />
    </>
  );
}

function MaintenanceCard({
  summary,
}: {
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  const maintenance = summary.maintenance;
  const estimatedShare = summary.nutrients.energyKcal.estimatedShare;

  return (
    <Card>
      <View style={styles.maintenanceHeader}>
        <View style={styles.maintenanceCopy}>
          <Text style={periodStyles.rowTitle}>Maintenance estimate</Text>
          <Text style={periodStyles.mutedSmall}>
            From intake and weight change
          </Text>
        </View>
        <Text style={periodStyles.rowTitle}>
          {maintenance._tag === "MaintenanceEstimateAvailable"
            ? `${formatKcal({ value: maintenance.maintenanceKcalPerDay })} kcal`
            : "Not yet"}
        </Text>
      </View>
      {maintenance._tag === "MaintenanceEstimateAvailable" ? (
        <Text style={periodStyles.body}>
          {maintenanceDerivationText({ estimate: maintenance })}
        </Text>
      ) : (
        <View style={styles.reasons}>
          {maintenance.reasons.map((reason) => (
            <Text key={reason._tag} style={periodStyles.body}>
              {`• ${maintenanceRefusalText({ reason })}`}
            </Text>
          ))}
        </View>
      )}
      <View accessible style={[styles.dataRow, periodStyles.divider]}>
        <Text style={periodStyles.body}>Data behind this</Text>
        <Text style={styles.dataValue}>
          {loggedDaysLabel({ dayAccounting: summary.dayAccounting })}
          {estimatedShare === null
            ? ""
            : ` · ${formatPercent({ share: estimatedShare })} estimated`}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rangeChips: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  maintenanceHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  maintenanceCopy: {
    minWidth: 0,
    flex: 1,
    gap: 2,
  },
  reasons: {
    gap: spacing.xs,
  },
  dataRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  dataValue: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.bold,
    lineHeight: tokens.type.lineHeight.sm,
    fontVariant: ["tabular-nums"],
  },
});
