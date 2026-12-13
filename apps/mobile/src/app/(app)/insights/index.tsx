import { BodyWeightPanel } from "@/components/body-weight/body-weight-panel";
import { InsightRangeHeader } from "@/components/nutrition/insight-range-header";
import {
  NutritionTrends,
  type NutritionChartKind,
} from "@/components/nutrition/nutrition-trends";
import { RangeSummary } from "@/components/nutrition/range-summary";
import {
  PeriodFailed,
  PeriodLoading,
  PeriodNoPlans,
} from "@/components/home/period-ui";
import { AppScreen } from "@/components/ui/app-screen";
import { CompactToggle } from "@/components/ui/compact-toggle";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  InsightTab,
  InsightsViewEvents,
  InsightsViewMachine,
  NutritionInsightsEvents,
  NutritionInsightsMachine,
} from "@/machines/insights-machine";
import { color, spacing } from "@/theme/tokens";
import {
  InsightDateRange,
  type InsightRangeDayCount,
} from "@mai/machines/insight-range";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option, Schema } from "effect";
import { router, useRouter } from "expo-router";
import { ChartColumn, TrendingUp } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

type InsightRangeDayCount = typeof InsightRangeDayCount.Type;

const InsightsSearchParams = Schema.Struct({
  endDateKey: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(Schema.Literals(["Week", "Month"])),
  startDateKey: Schema.optionalKey(Schema.String),
  tab: Schema.optionalKey(InsightTab),
});

export default function InsightsScreen() {
  const params = useSchemaLocalSearchParams(InsightsSearchParams);
  const initialTab = params.pipe(
    Option.match({
      onNone: () => "nutrition" as const,
      onSome: ({ tab }) => tab ?? "nutrition",
    })
  );
  const backLabel = params.pipe(
    Option.flatMap(({ from }) => Option.fromUndefinedOr(from)),
    Option.getOrElse(() => "Back")
  );
  const initialDateRange = params.pipe(
    Option.flatMap(({ endDateKey, startDateKey }) =>
      Schema.decodeUnknownOption(InsightDateRange)({ endDateKey, startDateKey })
    ),
    Option.getOrNull
  );
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(InsightsViewMachine, {
      dateRange: initialDateRange,
      initialTab,
    })
  );
  const view = snapshot.value;
  const appRouter = useRouter();
  const rangeKey = `${view.rangeDayCount}-${view.dateRange?.startDateKey}-${view.dateRange?.endDateKey}`;

  return (
    <AppScreen
      scroll
      contentStyle={styles.content}
      safeAreaEdges={["top"]}
      scrollProps={{
        showsVerticalScrollIndicator: false,
      }}
    >
      <InsightRangeHeader
        backLabel={backLabel}
        dateRange={view.dateRange}
        onBack={() => {
          if (appRouter.canGoBack()) {
            appRouter.back();
            return;
          }

          appRouter.replace("/");
        }}
        onSelect={(rangeDayCount, dateRange) => {
          send(InsightsViewEvents.SelectRange({ rangeDayCount, dateRange }));
        }}
        rangeDayCount={view.rangeDayCount}
        title={view.activeTab === "nutrition" ? "Intake" : "Weight"}
      />
      {view.activeTab === "nutrition" ? (
        <NutritionInsightsPanel
          chartKind={view.chartKind}
          controls={
            <>
              <CompactToggle
                value={view.chartKind}
                onSelect={(chartKind) => {
                  send(InsightsViewEvents.SelectChartKind({ chartKind }));
                }}
                options={[
                  { value: "daily", label: "Daily bars", icon: ChartColumn },
                  { value: "trend", label: "Trend chart", icon: TrendingUp },
                ]}
              />
              <CompactToggle
                value={view.includeEstimates ? "estimates" : "recorded"}
                onSelect={(value) => {
                  if ((value === "estimates") !== view.includeEstimates)
                    send(InsightsViewEvents.ToggleEstimates());
                }}
                options={[
                  {
                    value: "estimates",
                    label: "Include estimates",
                    symbol: "≈",
                  },
                  {
                    value: "recorded",
                    label: "Recorded values only",
                    symbol: "=",
                  },
                ]}
              />
            </>
          }
          key={`nutrition-${rangeKey}`}
          dateRange={view.dateRange}
          includeEstimates={view.includeEstimates}
          rangeDayCount={view.rangeDayCount}
        />
      ) : (
        <BodyWeightPanel
          chartKind={view.weightChartKind}
          controls={
            <CompactToggle
              value={view.weightChartKind}
              onSelect={(chartKind) => {
                send(InsightsViewEvents.SelectWeightChartKind({ chartKind }));
              }}
              options={[
                {
                  value: "trend",
                  label: "Show weight trend chart",
                  icon: TrendingUp,
                },
                {
                  value: "change",
                  label: "Show weights compared with the average",
                  icon: ChartColumn,
                },
              ]}
            />
          }
          key={`weight-${rangeKey}`}
          reportDateRange={view.dateRange}
          reportDayCount={view.rangeDayCount}
        />
      )}
    </AppScreen>
  );
}

function NutritionInsightsPanel({
  chartKind,
  controls,
  dateRange,
  includeEstimates,
  rangeDayCount,
}: {
  readonly chartKind: NutritionChartKind;
  readonly controls: ReactNode;
  readonly dateRange: InsightDateRange | null;
  readonly includeEstimates: boolean;
  readonly rangeDayCount: InsightRangeDayCount;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(NutritionInsightsMachine, {
      dateRange,
      rangeDayCount,
    })
  );
  const state = snapshot.state;

  if (state.path === "Loading") {
    return <PeriodLoading message="Loading intake" />;
  }

  if (state.path === "Failure") {
    return (
      <PeriodFailed
        message={state.value.message}
        onRetry={() => {
          send(NutritionInsightsEvents.Retry());
        }}
      />
    );
  }

  if (state.path === "NoPlans") {
    return <PeriodNoPlans dateKey={state.value.dateKey} />;
  }

  return (
    <View style={styles.nutritionStack}>
      <NutritionTrends
        chartKind={chartKind}
        controls={controls}
        includeEstimates={includeEstimates}
        currentReport={state.value.currentReport}
        onSelectDate={(dateKey) => {
          router.push({
            pathname: "/days/[dateKey]",
            params: {
              dateKey,
            },
          });
        }}
        todayDateKey={state.value.todayDateKey}
      />
      <RangeSummary
        includeEstimates={includeEstimates}
        rangeDayCount={snapshot.value.rangeDayCount}
        report={state.value.currentReport}
        todayDateKey={state.value.todayDateKey}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xxxl,
    backgroundColor: color.bg,
  },
  nutritionStack: {
    gap: spacing.xxxl,
    marginTop: spacing.xl,
  },
});
