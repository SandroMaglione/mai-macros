import { DayWeightRow } from "@/components/body-weight/day-weight-row";
import { ConnectionHint } from "@/components/home/connection-hint";
import { HomeScreen } from "@/components/home/home-screen";
import { DeviceDataOfferBanner } from "@/components/session/device-data-offer-banner";
import { Button } from "@/components/ui/button";
import { CalorieArc } from "@/components/ui/calorie-arc";
import { DateStepper } from "@/components/ui/date-stepper";
import { ItemRow } from "@/components/ui/item-row";
import { LoadingView } from "@/components/ui/loading-view";
import { MacroBar } from "@/components/ui/macro-bar";
import { MealRow } from "@/components/ui/meal-row";
import { MetricChip, MetricChipAction } from "@/components/ui/metric-chip";
import { Notice } from "@/components/ui/notice";
import { useMachine } from "@/hooks/use-machine";
import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { dayTitleLabel } from "@/lib/date-labels";
import { formatNumber } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import { mealEntriesEnergyAmount } from "@/lib/meal-labels";
import { TodayMachine } from "@/machines/today-machine";
import {
  formatNutrientAmount,
  nutrientTotalDisplay,
} from "@/lib/nutrient-total-display";
import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  DailyLogRouteStates,
  type DailyLogViewData,
} from "@/machines/daily-log-machine";
import { color, macroColors, spacing, textStyle } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { Array, Option, Schema } from "effect";
import { router } from "expo-router";
import { ArrowDown, ArrowUp, Droplet, Plus } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

const macroNutrients = [
  { key: "protein", label: "Protein", name: "proteinGrams" },
  { key: "carbs", label: "Carbs", name: "carbsGrams" },
  { key: "fat", label: "Fat", name: "fatGrams" },
] as const;

const secondaryNutrients = [
  { name: "fiberGrams", label: "Fiber" },
  { name: "sugarGrams", label: "Sugar" },
  { name: "saturatedFatGrams", label: "Sat fat" },
  { name: "saltGrams", label: "Salt" },
] as const;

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
      <HomeScreen anchorDateKey={dateKey} period="today">
        <DayStepper dateKey={dateKey} />
        <View style={styles.centered}>
          <LoadingView message="Loading the day" />
        </View>
      </HomeScreen>
    );
  }

  if (routeState.path === "Failed") {
    return (
      <HomeScreen anchorDateKey={dateKey} period="today">
        <DayStepper dateKey={dateKey} />
        <View style={styles.centered}>
          <Notice
            message={routeState.value.message}
            title="Daily log unavailable"
            tone="danger"
          />
          <Button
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

  return (
    <HomeScreen anchorDateKey={data.dateKey} period="today">
      <DayStepper dateKey={data.dateKey} />

      <ConnectionHint />

      {notice === null ? null : (
        <Notice message={notice} style={styles.notice} tone="danger" />
      )}

      <DeviceDataOfferBanner />

      {dayMode === "eating" ? null : (
        <View style={styles.modeRow}>
          <Text
            style={[
              styles.modeTag,
              dayMode === "fasting" ? styles.modeFasting : styles.modeSkipped,
            ]}
          >
            {dayMode === "fasting" ? "Fasting day" : "Not recorded"}
            <Text style={styles.modeHint}> · not counted</Text>
          </Text>
        </View>
      )}

      <EnergyArc dayMode={dayMode} nutrition={nutrition} plan={data.plan} />

      <View style={styles.macros}>
        {macroNutrients.map(({ key, label, name }) => {
          const planTarget = Reporting.getPlanNutrientTarget({
            nutrientName: name,
            plan: data.plan,
          });
          const target =
            planTarget === undefined || planTarget.amount <= 0
              ? undefined
              : planTarget;
          const display = nutrientTotalDisplay({ name, nutrition, target });
          const targetAmount =
            target === undefined
              ? null
              : formatNutrientAmount({
                  maximumFractionDigits: 0,
                  value: target.amount,
                });

          return (
            <MacroBar
              accessibilityLabel={`${label} ${display.amount} grams${targetAmount === null ? "" : ` of ${targetAmount}`}${display.targetState === "over" ? ", over target" : ""}`}
              amount={display.amount}
              colorValue={macroColors[key]}
              estimated={display.estimatedAmount}
              key={name}
              label={label}
              over={display.targetState === "over"}
              target={target?.amount}
              targetLabel={
                targetAmount === null
                  ? display.unknown
                    ? ""
                    : " g"
                  : ` / ${targetAmount} g`
              }
              total={display.value}
            />
          );
        })}
      </View>

      <View style={styles.metrics}>
        <DayWeightRow dateKey={data.dateKey} key={data.dateKey} />
        <MetricChip
          accessibilityHint="Opens the day details, where water can be lowered or cleared"
          accessibilityLabel={
            waterServings === null
              ? "Water not recorded"
              : `Water ${formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 })} litres`
          }
          icon={Droplet}
          label={
            waterServings === null
              ? "Water"
              : `${formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 })} L`
          }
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
        <OffTargetNutrients
          dateKey={data.dateKey}
          nutrition={nutrition}
          plan={data.plan}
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

          return (
            <MealRow
              accessibilityHint={
                energy === null
                  ? "Opens the meal to add food"
                  : "Opens the meal's items and food search"
              }
              accessibilityLabel={
                energy === null
                  ? `${meal.name}, nothing logged`
                  : `${meal.name}, ${energy} kilocalories`
              }
              disabled={false}
              divider={index > 0}
              key={meal.id}
              name={meal.name}
              onPress={() => {
                router.push({
                  pathname: "/days/[dateKey]/meals/[meal]",
                  params: { dateKey: data.dateKey, meal: meal.id },
                });
              }}
              unit="kcal"
              value={energy}
            />
          );
        })}
      </View>

      <View style={styles.details}>
        <ItemRow
          accessibilityHint="Opens water, day mode, plan and every nutrient"
          accessibilityLabel={`Day details, plan ${data.plan.name}`}
          detail={`${data.plan.name} · nutrients, water, day`}
          divider
          onPress={() => {
            router.push({
              pathname: "/days/[dateKey]/details",
              params: { dateKey: data.dateKey },
            });
          }}
          title="Day details"
          value={null}
        />
      </View>
    </HomeScreen>
  );
}

function EnergyArc({
  dayMode,
  nutrition,
  plan,
}: {
  readonly dayMode: Domain.DailyLogMode;
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly plan: Domain.Plan;
}) {
  const target = Reporting.getPlanNutrientTarget({
    nutrientName: "energyKcal",
    plan,
  });
  const eaten = nutrientTotalDisplay({ name: "energyKcal", nutrition });

  if (target === undefined || target.amount <= 0) {
    return (
      <CalorieArc
        accessibilityLabel={`${eaten.amount} kilocalories eaten, no calorie target`}
        caption="No calorie target"
        label="kcal eaten"
        progress={null}
        tone="muted"
        value={eaten.amount}
      />
    );
  }

  const remaining = nutrientTotalDisplay({
    mode: "remaining",
    name: "energyKcal",
    nutrition,
    target,
  });
  const over =
    Reporting.remainingNutrientTargetAmount({
      target,
      value: nutrition.totals.energyKcal,
    }) < 0;
  const targetLabel = formatNumber({
    maximumFractionDigits: 0,
    value: target.amount,
  });
  const value = remaining.amount.replace("-", "");

  return (
    <CalorieArc
      accessibilityLabel={`${value} kilocalories ${over ? "over" : "left"}, ${eaten.amount} of ${targetLabel} eaten`}
      caption={`${eaten.amount} of ${targetLabel}`}
      label={over ? "kcal over" : "kcal left"}
      progress={eaten.value / target.amount}
      tone={dayMode === "eating" ? (over ? "over" : "normal") : "muted"}
      value={value}
    />
  );
}

function OffTargetNutrients({
  dateKey,
  nutrition,
  plan,
}: {
  readonly dateKey: Domain.DateKey;
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly plan: Domain.Plan;
}) {
  if (nutrition.entriesCount === 0) {
    return null;
  }

  return secondaryNutrients.flatMap(({ label, name }) => {
    const target = Reporting.getPlanNutrientTarget({
      nutrientName: name,
      plan,
    });

    if (
      target === undefined ||
      nutrientTotalDisplay({ name, nutrition, target }).unknown
    ) {
      return [];
    }

    const evaluation = Reporting.evaluateNutrientTarget({
      target,
      value: nutrition.totals[name],
    });

    if (evaluation.status !== "above" && evaluation.status !== "below") {
      return [];
    }

    const bound =
      evaluation.status === "above"
        ? (target.upperBound ?? target.amount)
        : (target.lowerBound ?? target.amount);
    const difference = formatNutrientAmount({
      value: Math.abs(nutrition.totals[name] - bound),
    });
    const above = evaluation.status === "above";

    return [
      <MetricChip
        accessibilityHint="Opens the day details with every nutrient"
        accessibilityLabel={`${label} ${difference} grams ${above ? "over" : "under"} target`}
        icon={above ? ArrowUp : ArrowDown}
        key={name}
        label={`${label} ${above ? "+" : "−"}${difference} g`}
        onPress={() => {
          router.push({
            pathname: "/days/[dateKey]/details",
            params: { dateKey },
          });
        }}
        style={styles.metric}
        tone={above ? "warm" : "neutral"}
      />,
    ];
  });
}

function DayStepper({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  const isToday = dateKey === todayDateKey();

  return (
    <DateStepper
      accessibilityHint={isToday ? undefined : "Goes to today"}
      label={dayTitleLabel({ dateKey })}
      nextLabel="Next day"
      onNext={() => {
        router.push({
          pathname: "/days/[dateKey]",
          params: { dateKey: shiftDateKey({ dateKey, days: 1 }) },
        });
      }}
      onPressLabel={() => {
        if (!isToday) router.push("/");
      }}
      onPrevious={() => {
        router.push({
          pathname: "/days/[dateKey]",
          params: { dateKey: shiftDateKey({ dateKey, days: -1 }) },
        });
      }}
      previousLabel="Previous day"
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
  },
  fallback: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.gutter,
    backgroundColor: color.bg,
  },
  notice: {
    marginBottom: spacing.md,
  },
  modeRow: {
    alignItems: "center",
    marginTop: spacing.xs,
  },
  modeTag: {
    ...textStyle.caption,
    overflow: "hidden",
    borderRadius: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  modeFasting: {
    backgroundColor: color.coolSoft,
    color: color.cool,
  },
  modeSkipped: {
    backgroundColor: color.notRecordedBg,
    color: color.notRecordedText,
  },
  modeHint: {
    color: color.textMuted,
  },
  macros: {
    flexDirection: "row",
    gap: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  metrics: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  metric: {
    flexBasis: "40%",
    flexGrow: 1,
  },
  meals: {
    marginTop: spacing.lg,
  },
  details: {
    marginTop: spacing.xs,
  },
});
