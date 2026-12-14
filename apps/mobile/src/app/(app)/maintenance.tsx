import {
  BigValue,
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
  periodStyles,
} from "@/components/home/period-ui";
import { AppScreen } from "@/components/ui/app-screen";
import { BackBar } from "@/components/ui/back-bar";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { todayDateKey } from "@/lib/date-keys";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  dayCountLabel,
  formatDateRange,
  formatKcal,
  formatPercent,
  formatSignedKcal,
  formatSignedKilograms,
  maintenanceRefusalText,
} from "@/lib/period-labels";
import {
  MonthPeriodEvents,
  MonthPeriodMachine,
  MonthPeriodStates,
  type MonthRangeDayCount,
} from "@/machines/month-period-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import { Option, Schema } from "effect";
import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

const MaintenanceParams = Schema.Struct({
  rangeDayCount: Schema.optionalKey(Schema.Literals(["30", "90", "365"])),
});

const _rangeDayCounts = { "30": 30, "90": 90, "365": 365 } as const;

export default function MaintenanceScreen() {
  const rangeDayCount = useSchemaLocalSearchParams(MaintenanceParams).pipe(
    Option.flatMap(({ rangeDayCount }) =>
      Option.fromUndefinedOr(rangeDayCount)
    ),
    Option.map((value): MonthRangeDayCount => _rangeDayCounts[value]),
    Option.getOrElse((): MonthRangeDayCount => 30)
  );
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(MonthPeriodMachine, { rangeDayCount })
  );
  const ready = MonthPeriodStates.get(snapshot, "Range.Ready").pipe(
    Option.getOrNull
  );
  const failed = MonthPeriodStates.get(snapshot, "Range.Failed").pipe(
    Option.getOrNull
  );
  const summary = ready?.view.summary ?? null;

  return (
    <AppScreen
      scroll
      contentStyle={styles.content}
      safeAreaEdges={["top"]}
      scrollProps={{ showsVerticalScrollIndicator: false }}
    >
      <BackBar
        detail={
          summary === null
            ? undefined
            : formatDateRange({
                endDateKey: summary.endDateKey,
                startDateKey: summary.startDateKey,
              })
        }
        label="Month"
        onPress={() => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          router.replace("/month");
        }}
      />
      <Text accessibilityRole="header" style={styles.heading}>
        Maintenance
      </Text>
      {summary !== null ? (
        <MaintenanceContent summary={summary} />
      ) : failed !== null ? (
        <PeriodFailed
          message={failed.message}
          onRetry={() => {
            send(MonthPeriodEvents.Refresh());
          }}
        />
      ) : MonthPeriodStates.matches(snapshot, "Range.NoPlans") ? (
        <PeriodNoPlans dateKey={todayDateKey()} />
      ) : (
        <PeriodLoading message="Loading the estimate" />
      )}
    </AppScreen>
  );
}

function MaintenanceContent({
  summary,
}: {
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  const maintenance = summary.maintenance;
  const energy = summary.nutrients.energyKcal;
  const weight = summary.weight;
  const facts = [
    ...(maintenance._tag === "MaintenanceEstimateAvailable"
      ? [
          {
            label: "Average intake",
            value: `${formatKcal({ value: maintenance.averageIntakeKcal })} kcal/day`,
          },
          {
            label: "From weight change",
            value: `${formatSignedKcal({ value: maintenance.energyBalanceKcalPerDay })} kcal/day`,
          },
        ]
      : []),
    {
      label: "Weight trend",
      value:
        weight.changeKilograms === null
          ? "–"
          : `${formatSignedKilograms({ value: weight.changeKilograms })} kg in ${dayCountLabel({ count: weight.spanDays })}`,
    },
    {
      label: "Fully logged days",
      value: `${energy.dayCount} of ${summary.dayAccounting.elapsedDayCount}`,
    },
    {
      label: "Weigh-ins",
      value: String(weight.weighInCount),
    },
    {
      label: "Calories estimated",
      value:
        energy.estimatedShare === null
          ? "–"
          : formatPercent({ share: energy.estimatedShare }),
    },
  ];

  return (
    <View style={styles.stack}>
      <View style={styles.hero}>
        {maintenance._tag === "MaintenanceEstimateAvailable" ? (
          <BigValue
            accessibilityLabel={`Estimated maintenance ${formatKcal({ value: maintenance.maintenanceKcalPerDay })} kilocalories a day`}
            unit="kcal/day"
            value={formatKcal({ value: maintenance.maintenanceKcalPerDay })}
          />
        ) : (
          <BigValue tone="muted" unit="" value="Not yet" />
        )}
      </View>

      {maintenance._tag === "MaintenanceEstimateAvailable" ? null : (
        <View style={[styles.section, periodStyles.lined]}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            What it still needs
          </Text>
          {maintenance.reasons.map((reason) => (
            <View key={reason._tag} style={styles.reason}>
              <View style={styles.reasonDot} />
              <Text style={styles.reasonText}>
                {maintenanceRefusalText({ reason })}
              </Text>
            </View>
          ))}
        </View>
      )}

      <View style={[styles.section, periodStyles.lined]}>
        {facts.map((fact, index) => (
          <View
            accessible
            accessibilityLabel={`${fact.label}, ${fact.value}`}
            key={fact.label}
            style={[styles.fact, index === 0 ? null : periodStyles.divider]}
          >
            <Text style={styles.factLabel}>{fact.label}</Text>
            <Text style={styles.factValue}>{fact.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xxxl,
  },
  heading: {
    ...textStyle.title,
    marginTop: spacing.lg,
  },
  stack: {
    gap: spacing.section,
    marginTop: spacing.md,
  },
  hero: {
    gap: spacing.xs,
  },
  section: {
    gap: spacing.md,
  },
  sectionTitle: {
    ...textStyle.heading,
  },
  reason: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  reasonDot: {
    width: spacing.sm,
    height: spacing.sm,
    marginTop: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: color.warm,
  },
  reasonText: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  fact: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  factLabel: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
    color: color.textMuted,
  },
  factValue: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
});
