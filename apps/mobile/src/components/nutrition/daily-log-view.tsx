import { DayWeightChip } from "@/components/body-weight/day-weight-chip";
import { ConnectionHint } from "@/components/home/connection-hint";
import { HomeScreen } from "@/components/home/home-screen";
import { PeriodNavigator } from "@/components/home/period-navigator";
import { DaySummary } from "@/components/nutrition/day-summary";
import { DeviceDataOfferBanner } from "@/components/session/device-data-offer-banner";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { MetricChip, MetricChipAction } from "@/components/ui/metric-chip";
import { Notice } from "@/components/ui/notice";
import { Row, RowAdd } from "@/components/ui/row";
import { useMachine } from "@/hooks/use-machine";
import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { dayTitleLabel } from "@/lib/date-labels";
import { formatNumber } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import { mealEntriesEnergyAmount, mealFoodNamesLabel } from "@/lib/meal-labels";
import { TodayMachine } from "@/machines/today-machine";
import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  DailyLogRouteStates,
  type DailyLogViewData,
} from "@/machines/daily-log-machine";
import { color, spacing } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { Array, Option, Schema } from "effect";
import { router } from "expo-router";
import { ChevronRight, Droplet, Plus, RotateCcw } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

export function DailyLogRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(DailyLogRouteMachine, { dateKey })
  );
  const routeState = snapshot.state;

  if (routeState.path === "Loading" || routeState.path === "Redirected") {
    return (
      <HomeScreen
        anchorDateKey={dateKey}
        header={<DayHeader dateKey={dateKey} />}
      >
        <View style={styles.status}>
          <LoadingView message="Loading the day" />
        </View>
      </HomeScreen>
    );
  }

  if (routeState.path === "Failed") {
    return (
      <HomeScreen
        anchorDateKey={dateKey}
        header={<DayHeader dateKey={dateKey} />}
      >
        <View style={styles.status}>
          <Notice
            message={routeState.value.message}
            title="Day unavailable"
            tone="danger"
          />
          <Button
            icon={RotateCcw}
            onPress={() => {
              send(DailyLogRouteEvents.Reload());
            }}
            variant="secondary"
          >
            Try again
          </Button>
        </View>
      </HomeScreen>
    );
  }

  return (
    <DailyLogView
      data={routeState.value.data}
      disabled={!DailyLogRouteStates.matches(snapshot, "Ready.Idle")}
      notice={routeState.value.message}
      onSetWaterServings={(waterServings) => {
        send(DailyLogRouteEvents.SetWaterServings({ waterServings }));
      }}
    />
  );
}

export function DailyLogTodayRoute() {
  return Schema.decodeOption(Domain.DateKey)(todayDateKey()).pipe(
    Option.match({
      onNone: () => (
        <View style={styles.fallback}>
          <Notice
            message="Could not create a valid date for today."
            title="Daily log unavailable"
            tone="danger"
          />
        </View>
      ),
      onSome: (dateKey) => <DailyLogTrackedTodayRoute dateKey={dateKey} />,
    })
  );
}

function DailyLogTrackedTodayRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [today] = useMachine(() =>
    InsightsMachineAtoms.make(TodayMachine, { dateKey })
  );
  const currentDateKey = today.value.dateKey;

  return <DailyLogRoute dateKey={currentDateKey} key={currentDateKey} />;
}

function DailyLogView({
  data,
  disabled,
  notice,
  onSetWaterServings,
}: {
  readonly data: DailyLogViewData;
  readonly disabled: boolean;
  readonly notice: string | null;
  readonly onSetWaterServings: (
    waterServings: Domain.WaterServingCount | null
  ) => void;
}) {
  const meals = [...data.plan.meals].sort(
    (left, right) => left.position - right.position
  );
  const nutrition = Reporting.calculateMealEntriesNutrientTotals({
    foods: data.foods,
    mealEntries: data.mealEntries,
  });
  const dayMode = data.dailyLog?.mode ?? "eating";
  const waterServings = data.dailyLog?.waterServings ?? null;
  const waterLitres =
    waterServings === null
      ? null
      : formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 });

  return (
    <HomeScreen
      anchorDateKey={data.dateKey}
      header={<DayHeader dateKey={data.dateKey} />}
    >
      <ConnectionHint />

      {notice === null ? null : (
        <Notice message={notice} style={styles.notice} tone="danger" />
      )}

      <DeviceDataOfferBanner />

      <DaySummary mode={dayMode} nutrition={nutrition} plan={data.plan} />

      <View style={styles.metrics}>
        <DayWeightChip
          dateKey={data.dateKey}
          key={data.dateKey}
          style={styles.metric}
        />
        <MetricChip
          accessibilityHint="Opens the day details, where water can be lowered or cleared"
          accessibilityLabel={
            waterLitres === null
              ? "Water not recorded"
              : `Water ${waterLitres} litres`
          }
          icon={Droplet}
          label={waterLitres === null ? "Water" : `${waterLitres} L`}
          onPress={() => {
            router.push({
              pathname: "/days/[dateKey]/details",
              params: { dateKey: data.dateKey },
            });
          }}
          style={styles.metric}
          tone="cool"
          trailing={
            <MetricChipAction
              accessibilityLabel="Add 250 ml of water"
              disabled={disabled}
              icon={Plus}
              onPress={() => {
                Schema.decodeOption(Domain.WaterServingCount)(
                  (waterServings ?? 0) + 1
                ).pipe(Option.map(onSetWaterServings));
              }}
              tone="cool"
            />
          }
        />
      </View>

      <View style={styles.meals}>
        {meals.map((meal, index) => {
          const mealEntries = data.mealEntries.filter(
            (entry) => entry.mealId === meal.id
          );
          const energy = Array.isReadonlyArrayNonEmpty(mealEntries)
            ? mealEntriesEnergyAmount({ foods: data.foods, mealEntries })
            : null;
          const foodNames = mealFoodNamesLabel({
            foods: data.foods,
            mealEntries,
          });

          return (
            <Row
              accessibilityHint={
                energy === null
                  ? "Opens the meal to add food"
                  : "Opens the meal's items and food search"
              }
              accessibilityLabel={
                energy === null
                  ? `${meal.name}, nothing logged`
                  : `${meal.name}, ${energy} kilocalories, ${foodNames ?? ""}`
              }
              detail={foodNames}
              detailLines={2}
              divider={index > 0}
              key={meal.id}
              onPress={() => {
                router.push({
                  pathname: "/days/[dateKey]/meals/[meal]",
                  params: { dateKey: data.dateKey, meal: meal.id },
                });
              }}
              title={meal.name}
              trailing={energy === null ? <RowAdd /> : undefined}
              chevron={energy === null ? "none" : "right"}
              unit="kcal"
              value={energy}
            />
          );
        })}
      </View>

      <Button
        accessibilityHint="Opens water, day mode, plan and every nutrient"
        onPress={() => {
          router.push({
            pathname: "/days/[dateKey]/details",
            params: { dateKey: data.dateKey },
          });
        }}
        style={styles.details}
        trailingIcon={ChevronRight}
        variant="secondary"
      >
        Day details
      </Button>
    </HomeScreen>
  );
}

function DayHeader({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return (
    <PeriodNavigator
      anchorDateKey={dateKey}
      next={{
        accessibilityLabel: "Next day",
        onPress: () => {
          router.push({
            pathname: "/days/[dateKey]",
            params: { dateKey: shiftDateKey({ dateKey, days: 1 }) },
          });
        },
      }}
      period="today"
      previous={{
        accessibilityLabel: "Previous day",
        onPress: () => {
          router.push({
            pathname: "/days/[dateKey]",
            params: { dateKey: shiftDateKey({ dateKey, days: -1 }) },
          });
        },
      }}
      title={dayTitleLabel({ dateKey })}
    />
  );
}

const styles = StyleSheet.create({
  status: {
    gap: spacing.md,
    marginTop: spacing.xxxl,
  },
  fallback: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.gutter,
    backgroundColor: color.bg,
  },
  notice: {
    marginTop: spacing.md,
  },
  metrics: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  metric: {
    minWidth: 0,
    flex: 1,
  },
  meals: {
    marginTop: spacing.xxl,
  },
  details: {
    marginTop: spacing.xl,
  },
});
