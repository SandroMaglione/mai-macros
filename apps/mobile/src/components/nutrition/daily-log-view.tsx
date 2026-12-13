import { DayWeightRow } from "@/components/body-weight/day-weight-row";
import { useMachine, useMachineValue } from "@/hooks/use-machine";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  DailyLogRouteStates,
  previousMealFor,
  type DailyLogViewData,
} from "@/machines/daily-log-machine";
import {
  DisclosureCardEvents,
  DisclosureCardMachine,
  DisclosureCardStates,
} from "@/machines/disclosure-card-machine";
import { MealSectionBody } from "./meal-section";
import { NutrientProgressFill } from "./nutrient-progress-fill";
import { AppScreen } from "@/components/ui/app-screen";
import { BottomActionBar } from "@/components/ui/bottom-action-bar";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { PillButton } from "@/components/ui/pill-button";
import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { formatNumber } from "@/lib/format";
import {
  itemCountLabel,
  mealEntriesEnergyLabel,
} from "@/lib/meal-repeat-labels";
import {
  formatNutrientAmount,
  nutrientTotalDisplay,
} from "@/lib/nutrient-total-display";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import type { MealComparisons } from "@mai/nutrition";
import { router } from "expo-router";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option, Schema } from "effect";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  Apple,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Minus,
  Plus,
  Settings,
} from "lucide-react-native";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

const canDeleteDayProjection = AtomMachine.can(DailyLogRouteEvents.DeleteDay());

const macroNutrients = [
  { name: "proteinGrams", label: "Protein" },
  { name: "carbsGrams", label: "Carbs" },
  { name: "fatGrams", label: "Fat" },
] as const;

const secondaryNutrients = [
  { name: "fiberGrams", label: "Fiber" },
  { name: "sugarGrams", label: "Sugar" },
  { name: "saturatedFatGrams", label: "Sat fat" },
  { name: "saltGrams", label: "Salt" },
] as const;

const dayModeOptions = [
  { label: "Eating", mode: "eating" },
  { label: "Fasting", mode: "fasting" },
  { label: "Not recorded", mode: "not-recorded" },
] as const satisfies readonly {
  readonly label: string;
  readonly mode: Domain.DailyLogMode;
}[];

const dayModeConfirmationCopy = {
  eating: {
    action: "Count day",
    message:
      "All meals and entries on this day will be included in nutrition averages, trends, and insights.",
    title: "Count this day?",
  },
  fasting: {
    action: "Mark fasting",
    message:
      "You can keep adding and editing meals. The entire day, including any logged food, will be excluded from nutrition averages, trends, and insights.",
    title: "Mark as a fasting day?",
  },
  "not-recorded": {
    action: "Mark not recorded",
    message:
      "You can keep adding and editing meals. The entire day, including any logged food, will be excluded from nutrition averages, trends, and insights as missing or incomplete tracking.",
    title: "Mark as not recorded?",
  },
} satisfies Record<
  Domain.DailyLogMode,
  {
    readonly action: string;
    readonly message: string;
    readonly title: string;
  }
>;

export function DailyLogRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    InsightsMachineAtoms.make(DailyLogRouteMachine, { dateKey })
  );
  const canDeleteDay = useMachineValue(canDeleteDayProjection(machine));
  const routeState = snapshot.state;

  if (routeState.path === "Loading" || routeState.path === "Redirected") {
    return (
      <AppScreen contentStyle={styles.loadingContent}>
        <LoadingView message="Loading daily log" />
      </AppScreen>
    );
  }

  if (routeState.path === "Failed") {
    return (
      <AppScreen contentStyle={styles.centeredContent}>
        <Notice
          message={routeState.value.message}
          title="Daily log unavailable"
          tone="danger"
        />
        <Button
          onPress={() => {
            send(DailyLogRouteEvents.Reload());
          }}
          style={styles.retryButton}
          variant="secondary"
        >
          Try again
        </Button>
      </AppScreen>
    );
  }

  return (
    <DailyLogView
      canDeleteDay={canDeleteDay}
      data={routeState.value.data}
      disabled={!DailyLogRouteStates.matches(snapshot, "Ready.Idle")}
      notice={routeState.value.message}
      onDeleteDay={() => {
        send(DailyLogRouteEvents.DeleteDay());
      }}
      onRepeatMeal={(mealId) => {
        send(DailyLogRouteEvents.RepeatMeal({ mealId }));
      }}
      onSetDayMode={(mode) => {
        send(DailyLogRouteEvents.SetDayMode({ mode }));
      }}
      onSetWaterServings={(waterServings) => {
        send(DailyLogRouteEvents.SetWaterServings({ waterServings }));
      }}
      repeatingMealId={DailyLogRouteStates.get(
        snapshot,
        "Ready.Repeating"
      ).pipe(
        Option.map((state) => state.mealId),
        Option.getOrNull
      )}
    />
  );
}

export function DailyLogTodayRoute() {
  return Schema.decodeOption(Domain.DateKey)(todayDateKey()).pipe(
    Option.match({
      onNone: () => (
        <AppScreen contentStyle={styles.centeredContent}>
          <Notice
            message="Could not create a valid date for today."
            title="Daily log unavailable"
            tone="danger"
          />
        </AppScreen>
      ),
      onSome: (dateKey) => <DailyLogRoute dateKey={dateKey} />,
    })
  );
}

export function DailyLogView({
  canDeleteDay,
  data,
  disabled,
  notice,
  onDeleteDay,
  onRepeatMeal,
  onSetDayMode,
  onSetWaterServings,
  repeatingMealId,
}: {
  readonly canDeleteDay: boolean;
  readonly data: DailyLogViewData;
  readonly disabled: boolean;
  readonly notice: string | null;
  readonly onDeleteDay: () => void;
  readonly onRepeatMeal: (mealId: Domain.MealId) => void;
  readonly onSetDayMode: (mode: Domain.DailyLogMode) => void;
  readonly onSetWaterServings: (
    waterServings: Domain.WaterServingCount | null
  ) => void;
  readonly repeatingMealId: Domain.MealId | null;
}) {
  const meals = [...data.plan.meals].sort(
    (left, right) => left.position - right.position
  );
  const nutrition = Reporting.calculateMealEntriesNutrientTotals({
    foods: data.foods,
    mealEntries: data.mealEntries,
  });
  const dayMode = data.dailyLog?.mode ?? "eating";
  const loggedMealCount = meals.filter((meal) =>
    data.mealEntries.some((entry) => entry.mealId === meal.id)
  ).length;

  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top"]}
        scroll
        scrollProps={{ contentInsetAdjustmentBehavior: "never" }}
        style={styles.headerSafeArea}
      >
        <DayNavigationHeader dateKey={data.dateKey} mode={dayMode} />

        <View style={styles.body}>
          {notice === null ? null : <Notice message={notice} tone="danger" />}

          <DayWeightRow dateKey={data.dateKey} key={data.dateKey} />

          <DaySummaryCard
            dayMode={dayMode}
            loggedMealCount={loggedMealCount}
            mealCount={meals.length}
            nutrition={nutrition}
            plan={data.plan}
          />

          {Array.isReadonlyArrayNonEmpty(data.mealEntries) ? (
            <SecondaryNutrientStatus nutrition={nutrition} plan={data.plan} />
          ) : null}

          <View style={styles.card}>
            {meals.map((meal, index) => (
              <MealRow
                comparison={data.comparisons.find(
                  (comparison) => comparison.mealId === meal.id
                )}
                dateKey={data.dateKey}
                disabled={disabled}
                first={index === 0}
                foods={data.foods}
                key={meal.id}
                meal={meal}
                mealEntries={data.mealEntries.filter(
                  (entry) => entry.mealId === meal.id
                )}
                onRepeat={() => {
                  onRepeatMeal(meal.id);
                }}
                previous={previousMealFor({ data, mealId: meal.id })}
                repeating={repeatingMealId === meal.id}
                usual={
                  data.repeats.find(
                    (suggestion) => suggestion.mealId === meal.id
                  )?.usual ?? null
                }
              />
            ))}
          </View>

          <View style={styles.card}>
            <WaterRow
              disabled={disabled}
              onSetWaterServings={onSetWaterServings}
              waterServings={data.dailyLog?.waterServings ?? null}
            />
            <DayModeRow
              disabled={disabled}
              mode={dayMode}
              onSetDayMode={onSetDayMode}
            />
            <LinkRow
              label="Plan"
              onPress={() => {
                router.push({
                  pathname: "/plans",
                  params: { dateKey: data.dateKey },
                });
              }}
              value={data.plan.name}
            />
            {data.dailyLog === null ? null : (
              <LinkRow
                label="All nutrients and details"
                onPress={() => {
                  router.push({
                    pathname: "/days/[dateKey]/details",
                    params: { dateKey: data.dateKey },
                  });
                }}
                value=""
              />
            )}
          </View>

          {canDeleteDay ? (
            <Pressable
              accessibilityLabel="Delete empty day"
              accessibilityRole="button"
              disabled={disabled}
              onPress={onDeleteDay}
              style={({ pressed }) => [
                styles.deleteDay,
                pressed || disabled ? styles.pressed : null,
              ]}
            >
              <Text style={styles.deleteDayText}>Delete empty day</Text>
            </Pressable>
          ) : null}
        </View>
      </AppScreen>

      <DayBottomActionBar dateKey={data.dateKey} />
    </View>
  );
}

function DaySummaryCard({
  dayMode,
  loggedMealCount,
  mealCount,
  nutrition,
  plan,
}: {
  readonly dayMode: Domain.DailyLogMode;
  readonly loggedMealCount: number;
  readonly mealCount: number;
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly plan: Domain.Plan;
}) {
  const energyTarget = Reporting.getPlanNutrientTarget({
    nutrientName: "energyKcal",
    plan,
  });
  const eaten = nutrientTotalDisplay({ name: "energyKcal", nutrition });
  const remaining = nutrientTotalDisplay({
    mode: "remaining",
    name: "energyKcal",
    nutrition,
    target: energyTarget,
  });
  const over =
    energyTarget !== undefined &&
    Reporting.remainingNutrientTargetAmount({
      target: energyTarget,
      value: nutrition.totals.energyKcal,
    }) < 0;
  const heroAmount =
    energyTarget === undefined
      ? eaten.amount
      : remaining.amount.replace("-", "");
  const heroLabel =
    energyTarget === undefined
      ? "kcal eaten"
      : `kcal ${over ? "over" : "left of"} ${formatNumber({ maximumFractionDigits: 0, value: energyTarget.amount })}`;

  return (
    <View style={styles.card}>
      <View style={styles.heroRow}>
        <View
          accessible
          accessibilityLabel={`${heroAmount} ${heroLabel}`}
          style={styles.heroCopy}
        >
          <Text
            adjustsFontSizeToFit
            numberOfLines={1}
            style={[styles.heroValue, over ? styles.overText : null]}
          >
            {heroAmount}
          </Text>
          <Text style={styles.mutedSmall}>{heroLabel}</Text>
        </View>
        <View style={styles.heroAside}>
          {dayMode === "eating" ? null : (
            <Text
              style={[
                styles.modeTag,
                dayMode === "fasting"
                  ? styles.modeTagFasting
                  : styles.modeTagNotRecorded,
              ]}
            >
              {dayMode === "fasting" ? "Fasting" : "Not recorded"}
            </Text>
          )}
          {energyTarget === undefined ? null : (
            <Text style={styles.mutedSmallRight}>{eaten.amount} eaten</Text>
          )}
          <Text style={styles.mutedSmallRight}>
            {loggedMealCount} of {mealCount} meals
          </Text>
        </View>
      </View>
      <View style={[styles.track, styles.heroTrack]}>
        <NutrientProgressFill
          colorValue={over ? color.targetExceeded : color.progressFill}
          estimated={eaten.estimatedAmount}
          target={energyTarget?.amount}
          total={eaten.value}
        />
      </View>
      <View style={styles.macroRow}>
        {macroNutrients.map(({ label, name }) => {
          const target = Reporting.getPlanNutrientTarget({
            nutrientName: name,
            plan,
          });
          const display = nutrientTotalDisplay({ name, nutrition, target });

          return (
            <View
              accessible
              accessibilityLabel={`${label} ${display.amount} grams${target === undefined ? "" : ` of ${formatNutrientAmount({ value: target.amount, maximumFractionDigits: 0 })}`}${display.targetState === "over" ? ", over target" : ""}`}
              key={name}
              style={styles.macro}
            >
              <Text style={styles.mutedSmall}>{label}</Text>
              <Text numberOfLines={1} style={styles.macroValueRow}>
                <Text
                  style={[
                    styles.macroValue,
                    display.targetState === "over" ? styles.overText : null,
                  ]}
                >
                  {display.amount}
                </Text>
                <Text style={styles.mutedSmall}>
                  {target === undefined
                    ? display.unknown
                      ? ""
                      : " g"
                    : ` / ${formatNutrientAmount({ value: target.amount, maximumFractionDigits: 0 })} g`}
                </Text>
              </Text>
              <View style={styles.track}>
                <NutrientProgressFill
                  colorValue={
                    display.targetState === "over"
                      ? color.targetExceeded
                      : color.progressFill
                  }
                  estimated={display.estimatedAmount}
                  target={target?.amount}
                  total={display.value}
                />
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function SecondaryNutrientStatus({
  nutrition,
  plan,
}: {
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly plan: Domain.Plan;
}) {
  const statuses = secondaryNutrients.flatMap(({ label, name }) => {
    const target = Reporting.getPlanNutrientTarget({
      nutrientName: name,
      plan,
    });

    if (target === undefined) {
      return [];
    }

    const display = nutrientTotalDisplay({ name, nutrition, target });
    const evaluation = Reporting.evaluateNutrientTarget({
      target,
      value: nutrition.totals[name],
    });
    const bound =
      evaluation.status === "above"
        ? (target.upperBound ?? target.amount)
        : (target.lowerBound ?? target.amount);

    return [
      {
        amount: display.amount,
        difference: formatNutrientAmount({
          value: Math.abs(nutrition.totals[name] - bound),
        }),
        bound: formatNutrientAmount({ value: bound }),
        label,
        name,
        status: display.unknown ? ("unknown" as const) : evaluation.status,
      },
    ];
  });
  const offTarget = statuses.filter(
    (status) => status.status === "above" || status.status === "below"
  );
  const onTrack = statuses.filter((status) => status.status === "inside");
  const unknown = statuses.filter((status) => status.status === "unknown");
  const quietParts = [
    Array.isReadonlyArrayNonEmpty(onTrack)
      ? `${_joinLabels({ labels: onTrack.map((status) => status.label) })} on track`
      : null,
    Array.isReadonlyArrayNonEmpty(unknown)
      ? `${_joinLabels({ labels: unknown.map((status) => status.label) }).toLowerCase()} not recorded`
      : null,
  ].filter((part): part is string => part !== null);

  if (!Array.isReadonlyArrayNonEmpty(statuses)) {
    return null;
  }

  return (
    <View style={styles.statusRow}>
      {offTarget.map((status) => (
        <View
          accessible
          accessibilityLabel={`${status.label} ${status.amount} grams, ${status.difference} grams ${status.status === "above" ? "over" : "under"} ${status.bound} grams`}
          key={status.name}
          style={styles.chip}
        >
          <Text
            style={[
              styles.chipText,
              status.status === "above" ? styles.overText : styles.underText,
            ]}
          >
            {status.status === "above" ? "▲" : "▼"} {status.label}{" "}
            {status.amount} g · {status.difference} g{" "}
            {status.status === "above" ? "over" : "under"} {status.bound}
          </Text>
        </View>
      ))}
      {Array.isReadonlyArrayNonEmpty(quietParts) ? (
        <Text style={styles.mutedSmall}>{quietParts.join(" · ")}</Text>
      ) : null}
    </View>
  );
}

function _joinLabels({ labels }: { readonly labels: readonly string[] }) {
  return labels.length <= 1
    ? labels.join("")
    : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

function MealRow({
  comparison,
  dateKey,
  disabled,
  first,
  foods,
  meal,
  mealEntries,
  onRepeat,
  previous,
  repeating,
  usual,
}: {
  readonly comparison: MealComparisons.Baseline | undefined;
  readonly dateKey: Domain.DateKey;
  readonly disabled: boolean;
  readonly first: boolean;
  readonly foods: readonly Domain.Food[];
  readonly meal: Domain.PlanMeal;
  readonly mealEntries: readonly Domain.MealEntry[];
  readonly onRepeat: () => void;
  readonly previous: DailyLogViewData["repeats"][number]["previous"];
  readonly repeating: boolean;
  readonly usual: DailyLogViewData["repeats"][number]["usual"];
}) {
  const [disclosure, sendDisclosure] = useMachine(() =>
    AtomMachine.make(DisclosureCardMachine)
  );
  const expanded = DisclosureCardStates.matches(disclosure, "Expanded");
  const populated = Array.isReadonlyArrayNonEmpty(mealEntries);
  const estimatedCount = mealEntries.filter((mealEntry) => {
    const resolved = Reporting.resolveMealEntryNutrients({
      food:
        mealEntry.kind === "catalog"
          ? foods.find((food) => food.id === mealEntry.foodId)
          : undefined,
      mealEntry,
    });

    return resolved.energyKcal._tag === "Estimated";
  }).length;
  const summary = populated
    ? [
        itemCountLabel({ count: mealEntries.length }),
        estimatedCount > 0 ? `${estimatedCount} estimated` : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ")
    : usual !== null
      ? `Usually ${itemCountLabel({ count: usual.entries.length })} · ${mealEntriesEnergyLabel({ foods, mealEntries: usual.entries })}`
      : previous !== null
        ? `Last time ${itemCountLabel({ count: previous.entries.length })} · ${mealEntriesEnergyLabel({ foods, mealEntries: previous.entries })}`
        : "Nothing logged";
  const energyLabel = mealEntriesEnergyLabel({ foods, mealEntries }).replace(
    " kcal",
    ""
  );

  return (
    <View style={[styles.mealRow, first ? null : styles.rowDivider]}>
      <View style={styles.mealRowHeader}>
        <Pressable
          accessibilityHint={
            populated
              ? expanded
                ? "Hides the entries"
                : "Shows the entries and details"
              : "Opens food search"
          }
          accessibilityLabel={`${meal.name}, ${summary}${populated ? `, ${energyLabel} kilocalories` : ""}`}
          accessibilityRole="button"
          accessibilityState={populated ? { expanded } : undefined}
          onPress={() => {
            if (populated) {
              sendDisclosure(DisclosureCardEvents.Toggle());
              return;
            }

            router.push({
              pathname: "/days/[dateKey]/meals/[meal]/add",
              params: { dateKey, meal: meal.id },
            });
          }}
          style={({ pressed }) => [
            styles.mealRowMain,
            pressed ? styles.pressed : null,
          ]}
        >
          <View style={styles.mealRowCopy}>
            <Text numberOfLines={1} style={styles.rowTitle}>
              {meal.name}
            </Text>
            <Text numberOfLines={1} style={styles.mutedSmall}>
              {summary}
            </Text>
          </View>
          {populated ? (
            <View style={styles.mealRowEnergy}>
              <Text style={styles.rowValue}>{energyLabel}</Text>
              {expanded ? (
                <ChevronUp color={color.textMuted} size={16} />
              ) : (
                <ChevronDown color={color.textMuted} size={16} />
              )}
            </View>
          ) : null}
        </Pressable>
        {populated ? null : (
          <View style={styles.mealRowActions}>
            {previous === null ? null : (
              <PillButton
                accessibilityHint={`Adds the ${itemCountLabel({ count: previous.entries.length })} from ${previous.dateKey}`}
                accessibilityLabel={`Repeat ${meal.name}`}
                disabled={disabled}
                label="Repeat"
                loading={repeating}
                onPress={onRepeat}
                variant="primary"
              />
            )}
            <PillButton
              accessibilityLabel={`Add food to ${meal.name}`}
              disabled={disabled}
              icon={Plus}
              onPress={() => {
                router.push({
                  pathname: "/days/[dateKey]/meals/[meal]/add",
                  params: { dateKey, meal: meal.id },
                });
              }}
            />
          </View>
        )}
      </View>
      {populated && expanded ? (
        <MealSectionBody
          comparison={comparison}
          dateKey={dateKey}
          foods={foods}
          meal={meal.id}
          mealEntries={mealEntries}
          mealLabel={meal.name}
        />
      ) : null}
    </View>
  );
}

function WaterRow({
  disabled,
  onSetWaterServings,
  waterServings,
}: {
  readonly disabled: boolean;
  readonly onSetWaterServings: (
    waterServings: Domain.WaterServingCount | null
  ) => void;
  readonly waterServings: Domain.WaterServingCount | null;
}) {
  const liters = formatNumber({
    maximumFractionDigits: 2,
    value: (waterServings ?? 0) / 4,
  });

  return (
    <View style={styles.settingRow}>
      <View style={styles.mealRowCopy}>
        <Text style={styles.rowLabel}>Water</Text>
        <Text accessibilityLiveRegion="polite" style={styles.mutedSmall}>
          {waterServings === null
            ? "Not recorded · 250 ml a tap"
            : `${liters} L · ${waterServings} × 250 ml`}
        </Text>
      </View>
      {waterServings === null ? null : (
        <PillButton
          accessibilityLabel="Clear water recording"
          disabled={disabled}
          label="Clear"
          onPress={() => {
            onSetWaterServings(null);
          }}
        />
      )}
      <PillButton
        accessibilityLabel="Remove 250 ml of water"
        disabled={disabled || waterServings === null || waterServings === 0}
        icon={Minus}
        onPress={() => {
          Schema.decodeOption(Domain.WaterServingCount)(
            (waterServings ?? 0) - 1
          ).pipe(Option.map(onSetWaterServings));
        }}
      />
      <PillButton
        accessibilityLabel="Add 250 ml of water"
        disabled={disabled}
        icon={Plus}
        onPress={() => {
          Schema.decodeOption(Domain.WaterServingCount)(
            (waterServings ?? 0) + 1
          ).pipe(Option.map(onSetWaterServings));
        }}
      />
    </View>
  );
}

function DayModeRow({
  disabled,
  mode,
  onSetDayMode,
}: {
  readonly disabled: boolean;
  readonly mode: Domain.DailyLogMode;
  readonly onSetDayMode: (mode: Domain.DailyLogMode) => void;
}) {
  return (
    <View style={[styles.settingRow, styles.rowDivider]}>
      <Text style={styles.rowLabel}>Day</Text>
      <View accessibilityRole="radiogroup" style={styles.segmented}>
        {dayModeOptions.map((option) => {
          const selected = option.mode === mode;

          return (
            <Pressable
              accessibilityLabel={option.label}
              accessibilityRole="radio"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={option.mode}
              onPress={() => {
                if (selected) return;

                const confirmation = dayModeConfirmationCopy[option.mode];
                Alert.alert(confirmation.title, confirmation.message, [
                  { style: "cancel", text: "Cancel" },
                  {
                    onPress: () => {
                      onSetDayMode(option.mode);
                    },
                    text: confirmation.action,
                  },
                ]);
              }}
              style={({ pressed }) => [
                styles.segment,
                selected ? styles.segmentSelected : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentLabel,
                  selected ? styles.segmentLabelSelected : null,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function LinkRow({
  label,
  onPress,
  value,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly value: string;
}) {
  return (
    <Pressable
      accessibilityLabel={value === "" ? label : `${label}, ${value}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.settingRow,
        styles.rowDivider,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text style={[styles.rowLabel, styles.linkLabel]}>{label}</Text>
      <Text numberOfLines={1} style={styles.linkValue}>
        {value}
      </Text>
      <ChevronRight color={color.textMuted} size={16} />
    </Pressable>
  );
}

function DayNavigationHeader({
  dateKey,
  mode,
}: {
  readonly dateKey: Domain.DateKey;
  readonly mode: Domain.DailyLogMode;
}) {
  const previousDateKey = shiftDateKey({
    dateKey,
    days: -1,
  });
  const nextDateKey = shiftDateKey({
    dateKey,
    days: 1,
  });
  const currentDateKey = todayDateKey();
  const displayedDateRelativeLabel =
    dateKey === currentDateKey
      ? "Today"
      : dateKey ===
          shiftDateKey({
            dateKey: currentDateKey,
            days: -1,
          })
        ? "Yesterday"
        : dateKey ===
            shiftDateKey({
              dateKey: currentDateKey,
              days: 1,
            })
          ? "Tomorrow"
          : null;
  const displayedDateValue = new Date(`${dateKey}T00:00:00`);
  const displayedDate =
    displayedDateRelativeLabel === null
      ? {
          eyebrow: new Intl.DateTimeFormat("en-US", {
            weekday: "short",
          }).format(displayedDateValue),
          label: new Intl.DateTimeFormat("en-US", {
            day: "numeric",
            month: "short",
          }).format(displayedDateValue),
        }
      : {
          eyebrow: new Intl.DateTimeFormat("en-US", {
            weekday: "short",
            day: "numeric",
            month: "short",
          }).format(displayedDateValue),
          label: displayedDateRelativeLabel,
        };

  return (
    <AppHeader
      center={
        <Pressable
          accessibilityRole="button"
          accessibilityHint={
            mode === "eating"
              ? "Active day"
              : mode === "fasting"
                ? "Fasting day"
                : "Not recorded"
          }
          onPress={() => {
            router.push("/");
          }}
          style={({ pressed }) => [
            styles.dateButton,
            pressed ? styles.headerPressed : null,
          ]}
        >
          {displayedDate.eyebrow === null ? null : (
            <Text style={styles.dateEyebrow}>{displayedDate.eyebrow}</Text>
          )}
          <Text adjustsFontSizeToFit numberOfLines={1} style={styles.date}>
            {displayedDate.label}
          </Text>
        </Pressable>
      }
      embedded
      leading={
        <HeaderIconButton
          accessibilityLabel="Previous day"
          icon={ChevronLeft}
          onPress={() => {
            router.push({
              pathname: "/days/[dateKey]",
              params: {
                dateKey: previousDateKey,
              },
            });
          }}
        />
      }
      shadow
      style={styles.dayHeader}
      trailing={
        <HeaderIconButton
          accessibilityLabel="Next day"
          icon={ChevronRight}
          onPress={() => {
            router.push({
              pathname: "/days/[dateKey]",
              params: {
                dateKey: nextDateKey,
              },
            });
          }}
        />
      }
    />
  );
}

function DayBottomActionBar({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return (
    <BottomActionBar variant="tab">
      <BottomAction
        icon={Activity}
        label="Insights"
        onPress={() => {
          router.push("/insights");
        }}
      />
      <BottomAction
        icon={CalendarCheck}
        label="Events"
        onPress={() => {
          router.push({
            pathname: "/events",
            params: {
              dateKey,
            },
          });
        }}
      />
      <BottomAction
        icon={Apple}
        label="Foods"
        onPress={() => {
          router.push({
            pathname: "/foods",
            params: {
              dateKey,
            },
          });
        }}
      />
      <BottomAction
        icon={Settings}
        label="Settings"
        onPress={() => {
          router.push({
            pathname: "/settings",
            params: {
              dateKey,
            },
          });
        }}
      />
    </BottomActionBar>
  );
}

function HeaderIconButton({
  accessibilityLabel,
  icon: Icon,
  onPress,
}: {
  readonly accessibilityLabel: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerIconButton,
        pressed ? styles.headerPressed : null,
      ]}
    >
      <Icon color={color.white} size={22} strokeWidth={3} />
    </Pressable>
  );
}

function BottomAction({
  icon: Icon,
  label,
  onPress,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.bottomAction,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon color={color.actionSheetText} size={20} strokeWidth={2.8} />
      <Text numberOfLines={1} style={styles.bottomLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    gap: 0,
    paddingBottom: spacing.xl,
    backgroundColor: color.bg,
  },
  headerSafeArea: {
    backgroundColor: color.header,
  },
  body: {
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  card: {
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    padding: spacing.md,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  heroCopy: {
    minWidth: 0,
    flex: 1,
  },
  heroValue: {
    color: color.text,
    fontSize: 32,
    fontWeight: tokens.type.weight.bold,
    letterSpacing: -0.5,
    lineHeight: 38,
    fontVariant: ["tabular-nums"],
  },
  heroAside: {
    alignItems: "flex-end",
    gap: spacing.xxs,
    paddingTop: spacing.xs,
  },
  heroTrack: {
    height: 7,
    marginTop: spacing.md,
  },
  track: {
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: color.progressTrack,
    overflow: "hidden",
  },
  macroRow: {
    flexDirection: "row",
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  macro: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  macroValueRow: {
    fontVariant: ["tabular-nums"],
  },
  macroValue: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.bold,
  },
  mutedSmall: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  mutedSmallRight: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  overText: {
    color: color.targetExceeded,
  },
  underText: {
    color: color.warningText,
  },
  modeTag: {
    overflow: "hidden",
    borderRadius: radius.pill,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  modeTagFasting: {
    backgroundColor: color.safeBg,
    color: color.safeText,
  },
  modeTagNotRecorded: {
    backgroundColor: color.notRecordedBg,
    color: color.notRecordedText,
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  chip: {
    borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipText: {
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  mealRow: {
    paddingVertical: spacing.sm,
  },
  rowDivider: {
    borderTopColor: color.hairline,
    borderTopWidth: 1,
  },
  mealRowHeader: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  mealRowMain: {
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  mealRowCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  mealRowEnergy: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  mealRowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  rowTitle: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  rowValue: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.bold,
    lineHeight: tokens.type.lineHeight.sm,
    fontVariant: ["tabular-nums"],
  },
  settingRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  rowLabel: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  linkLabel: {
    flexShrink: 0,
  },
  linkValue: {
    minWidth: 0,
    flex: 1,
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.sm,
    textAlign: "right",
  },
  segmented: {
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    borderRadius: radius.pill,
    backgroundColor: color.bg,
    padding: 3,
  },
  segment: {
    minHeight: 32,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xs,
  },
  segmentSelected: {
    backgroundColor: color.surfaceRaised,
  },
  segmentLabel: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
  },
  segmentLabelSelected: {
    color: color.text,
  },
  deleteDay: {
    alignSelf: "center",
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  deleteDayText: {
    color: color.dangerText,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
  },
  centeredContent: {
    justifyContent: "center",
  },
  loadingContent: {
    alignItems: "center",
    justifyContent: "center",
  },
  retryButton: {
    marginTop: spacing.lg,
  },
  pressed: {
    opacity: 0.82,
  },
  dateButton: {
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xs,
  },
  dateEyebrow: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
    textTransform: "uppercase",
  },
  date: {
    color: color.text,
    fontSize: tokens.type.size.xl,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xl,
  },
  headerIconButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: "transparent",
  },
  headerPressed: {
    opacity: 0.82,
  },
  dayHeader: {
    marginBottom: 0,
  },
  bottomAction: {
    minHeight: 52,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  bottomLabel: {
    color: color.actionSheetText,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
  },
});
