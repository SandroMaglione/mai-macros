import { DayWeightChip } from "@/components/body-weight/day-weight-chip";
import { ConnectionHint } from "@/components/home/connection-hint";
import { HomeScreen } from "@/components/home/home-screen";
import { PeriodNavigator } from "@/components/home/period-navigator";
import { DaySummary } from "@/components/nutrition/day-summary";
import { DayTrackers } from "@/components/trackers/day-trackers";
import { DeviceDataOfferBanner } from "@/components/session/device-data-offer-banner";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { MetricChip, MetricChipAction } from "@/components/ui/metric-chip";
import { Notice } from "@/components/ui/notice";
import { RowAdd } from "@/components/ui/row";
import { useMachine, useMachineValue } from "@/hooks/use-machine";
import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { dayTitleLabel } from "@/lib/date-labels";
import { formatNumber } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import { mealEntriesEnergyAmount, mealEntryLines } from "@/lib/meal-labels";
import { TodayMachine } from "@/machines/today-machine";
import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  type DailyLogViewData,
  shownWaterServings,
} from "@/machines/daily-log-machine";
import {
  color,
  layout,
  portionColors,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option, Schema } from "effect";
import { router } from "expo-router";
import { Droplet, Plus, RotateCcw } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

const canSetWaterProjection = AtomMachine.can(
  DailyLogRouteEvents.SetWaterServings({ waterServings: null })
);

export function DailyLogRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    InsightsMachineAtoms.make(DailyLogRouteMachine, { dateKey })
  );
  const canSetWater = useMachineValue(canSetWaterProjection(machine));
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
      disabled={!canSetWater}
      notice={routeState.value.message}
      onSetWaterServings={(waterServings) => {
        send(DailyLogRouteEvents.SetWaterServings({ waterServings }));
      }}
      waterServings={shownWaterServings(snapshot)}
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
  waterServings,
}: {
  readonly data: DailyLogViewData;
  readonly disabled: boolean;
  readonly notice: string | null;
  readonly onSetWaterServings: (
    waterServings: Domain.WaterServingCount | null
  ) => void;
  readonly waterServings: Domain.WaterServingCount | null;
}) {
  const meals = [...data.plan.meals].sort(
    (left, right) => left.position - right.position
  );
  const nutrition = Reporting.calculateMealEntriesNutrientTotals({
    foods: data.foods,
    mealEntries: data.mealEntries,
  });
  const dayMode = data.dailyLog?.mode ?? "eating";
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
        {waterLitres === null ? (
          <MetricChip
            accessibilityLabel="Add water, 250 ml"
            disabled={disabled}
            icon={Plus}
            label="Add water"
            onPress={() => {
              Schema.decodeOption(Domain.WaterServingCount)(1).pipe(
                Option.map(onSetWaterServings)
              );
            }}
            style={styles.metric}
            tone="cool"
          />
        ) : (
          <MetricChip
            accessibilityHint="Opens the day details, where water can be lowered or cleared"
            accessibilityLabel={`Water ${waterLitres} litres`}
            icon={Droplet}
            label={`${waterLitres} L`}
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
        )}
      </View>

      <View style={styles.meals}>
        {meals.map((meal, index) => {
          const mealEntries = data.mealEntries.filter(
            (entry) => entry.mealId === meal.id
          );
          const energy = Array.isReadonlyArrayNonEmpty(mealEntries)
            ? mealEntriesEnergyAmount({ foods: data.foods, mealEntries })
            : null;
          const lines = mealEntryLines({
            foods: data.foods,
            mealEntries,
          });

          return (
            <Pressable
              accessibilityHint={
                energy === null
                  ? "Opens the meal to add food"
                  : "Opens the meal's items and food search"
              }
              accessibilityLabel={
                energy === null
                  ? `${meal.name}, nothing logged`
                  : `${meal.name}, ${energy} kilocalories, ${lines.map((line) => line.name).join(", ")}`
              }
              accessibilityRole="button"
              key={meal.id}
              onPress={() => {
                router.push({
                  pathname: "/days/[dateKey]/meals/[meal]",
                  params: { dateKey: data.dateKey, meal: meal.id },
                });
              }}
              style={({ pressed }) => [
                styles.meal,
                index > 0 ? styles.mealDivider : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <View style={styles.mealHeader}>
                <Text numberOfLines={1} style={styles.mealName}>
                  {meal.name}
                </Text>
                {energy === null ? (
                  <RowAdd />
                ) : (
                  <Text style={styles.mealEnergy}>
                    {energy}
                    <Text style={styles.mealUnit}> kcal</Text>
                  </Text>
                )}
              </View>
              {Array.isReadonlyArrayNonEmpty(lines) ? (
                <View style={styles.mealLines}>
                  {lines.map((line, lineIndex) => (
                    <View key={line.id} style={styles.mealLine}>
                      <View style={styles.mealLineCopy}>
                        <Text numberOfLines={1} style={styles.mealLineName}>
                          {line.name}
                        </Text>
                        <Text style={styles.mealLineEnergy}>
                          {line.energy}
                          {line.energy === "—" ? null : (
                            <Text style={styles.mealLineUnit}> kcal</Text>
                          )}
                        </Text>
                      </View>
                      <View style={styles.mealLineTrack}>
                        <View
                          style={[
                            styles.mealLineFill,
                            {
                              backgroundColor:
                                portionColors[
                                  lineIndex % portionColors.length
                                ] ?? color.accent,
                              width: `${Math.round(line.share * 100)}%`,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {Option.match(Schema.decodeOption(Domain.DateKey)(todayDateKey()), {
        onNone: () => null,
        onSome: (today) => (
          <DayTrackers
            dateKey={data.dateKey}
            key={data.dateKey}
            todayDateKey={today}
          />
        ),
      })}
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
      onOpenDayDetails={() => {
        router.push({
          pathname: "/days/[dateKey]/details",
          params: { dateKey },
        });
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
    marginTop: spacing.section,
  },
  metric: {
    minWidth: 0,
    flex: 1,
  },
  meals: {
    marginTop: spacing.xxl,
  },
  meal: {
    minHeight: layout.rowHeight,
    justifyContent: "center",
    gap: spacing.lg,
    paddingVertical: spacing.xxl,
  },
  mealDivider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  pressed: {
    opacity: 0.72,
  },
  mealHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  mealName: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
  mealEnergy: {
    ...textStyle.number,
    flexShrink: 0,
  },
  mealUnit: {
    ...textStyle.caption,
    fontWeight: textStyle.small.fontWeight,
  },
  mealLines: {
    gap: spacing.lg,
  },
  mealLine: {
    gap: spacing.xs + 1,
  },
  mealLineCopy: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.md,
  },
  mealLineName: {
    ...textStyle.small,
    minWidth: 0,
    flex: 1,
  },
  mealLineEnergy: {
    ...textStyle.small,
    color: color.text,
    flexShrink: 0,
    fontVariant: ["tabular-nums"],
  },
  mealLineUnit: {
    ...textStyle.caption,
    color: color.textSubtle,
  },
  mealLineTrack: {
    height: 4,
    overflow: "hidden",
    borderRadius: radius.pill,
    backgroundColor: color.progressTrack,
  },
  mealLineFill: {
    height: 4,
    borderRadius: radius.pill,
  },
});
