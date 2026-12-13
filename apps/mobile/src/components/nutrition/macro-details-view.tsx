import { nutrientTargetLabels } from "@/lib/nutrient-target-label";
import { NutrientProgressFill } from "@/components/nutrition/nutrient-progress-fill";
import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { BackBar } from "@/components/ui/back-bar";
import { MealComparison } from "@/components/nutrition/meal-comparison";
import { Notice } from "@/components/ui/notice";
import {
  formatCurrencyMinor,
  formatNumber,
  mealEntryMassGrams,
} from "@/lib/format";
import { useMachine } from "@/hooks/use-machine";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  MacroDetailsRouteEvents,
  MacroDetailsRouteMachine,
  MacroDetailsSelectionEvents,
  MacroDetailsSelectionMachine,
} from "@/machines/macro-details-machine";
import { shortDateLabel } from "@/lib/date-labels";
import {
  color,
  layout,
  radius,
  spacing,
  textStyle,
  tokens,
} from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import * as Utils from "@mai/nutrition/utils";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Order } from "effect";
import { router } from "expo-router";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react-native";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

const FoodWeightMetricName = "foodWeightGrams";
const FoodCostMetricName = "foodCostEur";

type NutrientUnit = "g" | "kcal";

type NutrientDetail = {
  readonly colorValue: string;
  readonly label: string;
  readonly nutrientName: Reporting.NutrientName;
  readonly trackColor: string;
  readonly unit: NutrientUnit;
};

type FoodMealEntry = {
  readonly cost: Reporting.EntryCost | null;
  readonly food: Domain.Food;
  readonly mealEntry: Domain.MealEntry;
  readonly nutrients: ReturnType<typeof Utils.calculateEntryNutrients>;
};

type FoodNutrientContribution = {
  readonly entries: readonly FoodMealEntry[];
  readonly food: Domain.Food;
  readonly quantityGrams: number;
  readonly totals: Reporting.NutrientTotals;
};

const nutrientDetails = [
  {
    colorValue: color.nutritionEnergy,
    label: "Calories",
    nutrientName: "energyKcal",
    trackColor: color.progressTrack,
    unit: "kcal",
  },
  {
    colorValue: color.nutritionFat,
    label: "Fat",
    nutrientName: "fatGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
  {
    colorValue: color.nutritionFat,
    label: "Sat fat",
    nutrientName: "saturatedFatGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
  {
    colorValue: color.nutritionCarbs,
    label: "Carbs",
    nutrientName: "carbsGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
  {
    colorValue: color.nutritionSugar,
    label: "Sugar",
    nutrientName: "sugarGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
  {
    colorValue: color.nutritionFiber,
    label: "Fiber",
    nutrientName: "fiberGrams",
    trackColor: color.okSoft,
    unit: "g",
  },
  {
    colorValue: color.nutritionProtein,
    label: "Protein",
    nutrientName: "proteinGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
  {
    colorValue: color.nutritionSalt,
    label: "Salt",
    nutrientName: "saltGrams",
    trackColor: color.progressTrack,
    unit: "g",
  },
] as const satisfies readonly NutrientDetail[];

export function MacroDetailsRoute({
  dateKey,
  meal,
}: {
  readonly dateKey: Domain.DateKey;
  readonly meal: Domain.MealId;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(MacroDetailsRouteMachine, { dateKey, meal })
  );
  const routeState = snapshot.state;

  if (routeState.path === "Loading" || routeState.path === "Redirected") {
    return (
      <AppScreen contentStyle={styles.centered}>
        <LoadingView message="Loading details" />
      </AppScreen>
    );
  }

  if (routeState.path === "Failed") {
    return (
      <AppScreen contentStyle={styles.centered}>
        <Notice message={routeState.value.message} tone="danger" />
        <Button
          icon={RotateCcw}
          onPress={() => {
            send(MacroDetailsRouteEvents.Reload());
          }}
          variant="secondary"
        >
          Try again
        </Button>
      </AppScreen>
    );
  }

  const { data } = routeState.value;

  return (
    <AppScreen contentStyle={styles.content} safeAreaEdges={["top"]} scroll>
      <BackBar
        detail={shortDateLabel({ dateKey: data.dateKey })}
        label={data.mealLabel}
        onPress={() => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          router.replace({
            pathname: "/days/[dateKey]/meals/[meal]",
            params: { dateKey: data.dateKey, meal: data.meal },
          });
        }}
      />
      <Text accessibilityRole="header" style={styles.title}>
        Nutrients and details
      </Text>
      <NutrientBreakdown
        foods={data.foods}
        mealEntries={data.mealEntries}
        plan={data.plan}
        withTarget={false}
      />
      {Array.isReadonlyArrayNonEmpty(data.mealEntries) ? (
        <View style={styles.comparison}>
          <MealComparison
            baseline={data.comparison ?? undefined}
            foods={data.foods}
            mealEntries={data.mealEntries}
            mealLabel={data.mealLabel}
          />
        </View>
      ) : null}
    </AppScreen>
  );
}

export function NutrientBreakdown({
  foods,
  mealEntries,
  plan,
  withTarget,
}: {
  readonly foods: readonly Domain.Food[];
  readonly mealEntries: readonly Domain.MealEntry[];
  readonly plan: Domain.Plan;
  readonly withTarget: boolean;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(MacroDetailsSelectionMachine)
  );
  const nutrition = Reporting.calculateMealEntriesNutrientTotals({
    foods,
    mealEntries,
  });
  const includeEstimates = snapshot.value.includeEstimates;
  const totals = includeEstimates ? nutrition.totals : nutrition.recorded;
  const entries = mealEntries
    .filter(Domain.isCatalogMealEntry)
    .flatMap((mealEntry) => {
      const food = foods.find((candidate) => candidate.id === mealEntry.foodId);

      return food === undefined
        ? []
        : [
            {
              cost: Reporting.calculateEntryCost({
                food,
                quantity: mealEntry.quantity,
              }),
              food,
              mealEntry,
              nutrients: Utils.calculateEntryNutrients({
                food,
                nutritionMultiplier: mealEntry.nutritionMultiplier,
              }),
            },
          ];
    });
  const weightTotals = Reporting.calculateMealEntriesWeightTotals({
    foods,
    mealEntries,
  });
  const costTotals = Reporting.calculateMealEntriesCostTotals({
    foods,
    mealEntries,
  });
  const gramsPerCalorie = Reporting.calculateGramsPerCalorie({
    energyKcal: nutrition.totals.energyKcal,
    quantityGrams: weightTotals.quantityGrams,
  });
  const ratio =
    weightTotals.resolvedEntriesCount !== weightTotals.entriesCount ||
    nutrition.coverage.energyKcal < nutrition.entriesCount ||
    gramsPerCalorie === null
      ? "—"
      : `${nutrition.estimatedCoverage.energyKcal > 0 ? "≈ " : ""}${formatNumber({ maximumFractionDigits: gramsPerCalorie < 1 ? 2 : 1, value: gramsPerCalorie })}`;

  return (
    <View style={styles.nutrientList}>
      <View style={styles.estimateControl}>
        <View style={styles.nutrientCopy}>
          <Text style={styles.controlTitle}>Include estimates</Text>
        </View>
        <Switch
          accessibilityLabel="Include estimates"
          value={includeEstimates}
          onValueChange={() => {
            send(MacroDetailsSelectionEvents.ToggleEstimates());
          }}
          trackColor={{ true: color.accent }}
        />
      </View>
      {nutrientDetails.map((nutrient) => {
        const selected =
          snapshot.value.selectedMetricName === nutrient.nutrientName;
        const total = Reporting.getNutrientTotal({
          nutrientName: nutrient.nutrientName,
          totals,
        });

        return (
          <View key={nutrient.nutrientName} style={styles.nutrientGroup}>
            <NutrientRow
              estimatedAmount={
                includeEstimates
                  ? nutrition.estimated[nutrient.nutrientName]
                  : 0
              }
              estimated={
                nutrition.missing[nutrient.nutrientName] > 0 ||
                (includeEstimates &&
                  nutrition.estimatedCoverage[nutrient.nutrientName] > 0)
              }
              unknown={
                nutrition.coverage[nutrient.nutrientName] === 0 &&
                nutrition.entriesCount > 0
              }
              nutrient={nutrient}
              onPress={() => {
                send(
                  MacroDetailsSelectionEvents.SelectMetric({
                    metricName: nutrient.nutrientName,
                  })
                );
              }}
              selected={selected}
              target={Reporting.getPlanNutrientTarget({
                nutrientName: nutrient.nutrientName,
                plan,
              })}
              total={total}
              withTarget={withTarget}
            />
            {selected ? (
              <NutrientContributors
                entries={entries.filter(
                  ({ food, mealEntry }) =>
                    includeEstimates ||
                    Reporting.resolveMealEntryNutrients({ food, mealEntry })[
                      nutrient.nutrientName
                    ]._tag === "Recorded"
                )}
                nutrient={nutrient}
                total={total}
              />
            ) : null}
          </View>
        );
      })}

      <View style={styles.secondaryMetricDivider}>
        <View style={styles.secondaryMetricDividerLine} />
        <Text style={styles.secondaryMetricDividerLabel}>
          Secondary metrics
        </Text>
        <View style={styles.secondaryMetricDividerLine} />
      </View>

      <View style={styles.nutrientGroup}>
        <WeightRow
          isComplete={
            weightTotals.resolvedEntriesCount === weightTotals.entriesCount
          }
          onPress={() => {
            send(
              MacroDetailsSelectionEvents.SelectMetric({
                metricName: FoodWeightMetricName,
              })
            );
          }}
          selected={snapshot.value.selectedMetricName === FoodWeightMetricName}
          total={weightTotals.quantityGrams}
        />
        {snapshot.value.selectedMetricName === FoodWeightMetricName ? (
          <WeightContributors
            entries={entries}
            total={weightTotals.quantityGrams}
          />
        ) : null}
      </View>
      <View
        accessible
        accessibilityLabel={`Weight per calorie ${ratio} grams per kilocalorie`}
        style={[styles.nutrientGroup, styles.ratioRow]}
      >
        <Text style={styles.nutrientLabel}>Weight / calorie</Text>
        <Text style={styles.ratioValue}>{ratio} g/kcal</Text>
      </View>
      <View style={styles.nutrientGroup}>
        <CostRow
          isComplete={
            costTotals.resolvedEntriesCount === costTotals.entriesCount
          }
          onPress={() => {
            send(
              MacroDetailsSelectionEvents.SelectMetric({
                metricName: FoodCostMetricName,
              })
            );
          }}
          selected={snapshot.value.selectedMetricName === FoodCostMetricName}
          totalMinor={costTotals.costMinorByCurrency.EUR}
        />
        {snapshot.value.selectedMetricName === FoodCostMetricName ? (
          <CostContributors
            entries={entries}
            totalMinor={costTotals.costMinorByCurrency.EUR}
          />
        ) : null}
      </View>
    </View>
  );
}

function CostRow({
  isComplete,
  onPress,
  selected,
  totalMinor,
}: {
  readonly isComplete: boolean;
  readonly onPress: () => void;
  readonly selected: boolean;
  readonly totalMinor: number;
}) {
  return (
    <Pressable
      accessibilityLabel={`${isComplete ? "Food" : "Resolved food"} cost details`}
      accessibilityRole="button"
      accessibilityState={{ expanded: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.nutrientRow,
        selected ? styles.nutrientRowSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.nutrientTopRow}>
        {selected ? (
          <ChevronDown color={color.textMuted} size={18} strokeWidth={2.8} />
        ) : (
          <ChevronRight color={color.textMuted} size={18} strokeWidth={2.8} />
        )}
        <View style={styles.nutrientCopy}>
          <Text
            numberOfLines={1}
            style={[styles.nutrientLabel, { color: color.safeText }]}
          >
            {isComplete ? "Food cost" : "Resolved cost"}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={[styles.nutrientValue, { color: color.safeText }]}
        >
          {formatCurrencyMinor({ currency: "EUR", minorValue: totalMinor })}
          {isComplete ? "" : "+"}
        </Text>
      </View>
      <View style={styles.nutrientTrack}>
        <View
          style={[
            styles.nutrientFill,
            {
              backgroundColor: color.safeText,
              width: totalMinor <= 0 ? "0%" : "100%",
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

function CostContributors({
  entries,
  totalMinor,
}: {
  readonly entries: readonly FoodMealEntry[];
  readonly totalMinor: number;
}) {
  const contributions = Object.values(
    entries.reduce<
      Record<
        string,
        {
          readonly costMinor: number;
          readonly food: Domain.Food;
        }
      >
    >((costByFood, entry) => {
      if (entry.cost?.currency !== "EUR") {
        return costByFood;
      }

      const previous = costByFood[entry.food.id];
      return {
        ...costByFood,
        [entry.food.id]: {
          costMinor: (previous?.costMinor ?? 0) + entry.cost.costMinor,
          food: entry.food,
        },
      };
    }, {})
  ).sort((left, right) => right.costMinor - left.costMinor);
  const unresolvedFoods = Object.values(
    entries.reduce<Record<string, Domain.Food>>((foodsById, entry) => {
      if (entry.cost !== null) {
        return foodsById;
      }

      return {
        ...foodsById,
        [entry.food.id]: entry.food,
      };
    }, {})
  ).sort((left, right) => left.name.localeCompare(right.name));

  return (
    <View style={styles.contributors}>
      {!Array.isReadonlyArrayNonEmpty(contributions) &&
      !Array.isReadonlyArrayNonEmpty(unresolvedFoods) ? (
        <View style={styles.emptyContributors}>
          <Text style={styles.emptyContributorsText}>
            No foods are logged for this selection.
          </Text>
        </View>
      ) : null}
      {!Array.isReadonlyArrayNonEmpty(contributions)
        ? null
        : contributions.map((contribution) => {
            const share =
              totalMinor <= 0 ? 0 : contribution.costMinor / totalMinor;
            const clampedShare = Math.max(0, Math.min(1, share));
            const percentLabel = formatNumber({
              maximumFractionDigits: 0,
              value: clampedShare * 100,
            });

            return (
              <CostContributionRow
                food={contribution.food}
                key={contribution.food.id}
                percentLabel={percentLabel}
                progress={clampedShare}
                value={formatCurrencyMinor({
                  currency: "EUR",
                  minorValue: contribution.costMinor,
                })}
              />
            );
          })}
      {!Array.isReadonlyArrayNonEmpty(unresolvedFoods)
        ? null
        : unresolvedFoods.map((food) => (
            <CostContributionRow
              food={food}
              key={`unresolved-${food.id}`}
              percentLabel="0"
              progress={0}
              value="–"
            />
          ))}
    </View>
  );
}

function CostContributionRow({
  food,
  percentLabel,
  progress,
  value,
}: {
  readonly food: Domain.Food;
  readonly percentLabel: string;
  readonly progress: number;
  readonly value: string;
}) {
  return (
    <View style={styles.contributionRow}>
      <View style={styles.contributionCopy}>
        <Text numberOfLines={1} style={styles.contributionName}>
          {food.name}
        </Text>
        {food.brand === undefined ? null : (
          <Text numberOfLines={1} style={styles.contributionDetail}>
            {food.brand}
          </Text>
        )}
      </View>
      <View style={styles.contributionImpact}>
        <View style={styles.contributionValueRow}>
          <Text style={[styles.contributionPercent, { color: color.safeText }]}>
            ({percentLabel}%)
          </Text>
          <Text style={[styles.contributionValue, { color: color.safeText }]}>
            {value}
          </Text>
        </View>
        <View style={styles.contributionTrack}>
          <View
            style={[
              styles.contributionFill,
              {
                backgroundColor: color.safeText,
                width: `${progress * 100}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

function NutrientRow({
  estimatedAmount,
  unknown,
  estimated,
  nutrient,
  onPress,
  selected,
  target,
  total,
  withTarget,
}: {
  readonly estimatedAmount: number;
  readonly unknown: boolean;
  readonly estimated: boolean;
  readonly nutrient: NutrientDetail;
  readonly onPress: () => void;
  readonly selected: boolean;
  readonly target: Reporting.NutrientTarget | undefined;
  readonly total: number;
  readonly withTarget: boolean;
}) {
  const hasTarget = withTarget && target !== undefined;
  const valueLabel = _formatNutrientValue({
    unit: nutrient.unit,
    value: total,
  });

  return (
    <Pressable
      accessibilityLabel={`${nutrient.label} details`}
      accessibilityRole="button"
      accessibilityState={{ expanded: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.nutrientRow,
        selected ? styles.nutrientRowSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.nutrientTopRow}>
        {selected ? (
          <ChevronDown color={color.textMuted} size={18} strokeWidth={2.8} />
        ) : (
          <ChevronRight color={color.textMuted} size={18} strokeWidth={2.8} />
        )}
        <View style={styles.nutrientCopy}>
          <Text numberOfLines={1} style={styles.nutrientLabel}>
            {nutrient.label}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={[styles.nutrientValue, { color: nutrient.colorValue }]}
        >
          {estimated ? "≈ " : ""}
          {unknown ? "—" : valueLabel}
        </Text>
      </View>
      {hasTarget ? (
        <Text style={styles.caption}>
          {nutrientTargetLabels[target.semantics].symbol}{" "}
          {_formatNutrientValue({ unit: nutrient.unit, value: target.amount })}
        </Text>
      ) : null}
      <View
        style={[
          styles.nutrientTrack,
          {
            backgroundColor: color.progressTrack,
          },
        ]}
      >
        <NutrientProgressFill
          colorValue={nutrient.colorValue}
          total={total}
          estimated={estimatedAmount}
          target={target?.amount}
        />
      </View>
    </Pressable>
  );
}

function WeightRow({
  isComplete,
  onPress,
  selected,
  total,
}: {
  readonly isComplete: boolean;
  readonly onPress: () => void;
  readonly selected: boolean;
  readonly total: number;
}) {
  const clampedProgress = total <= 0 ? 0 : 1;

  return (
    <Pressable
      accessibilityLabel={`${isComplete ? "Food" : "Resolved food"} weight details`}
      accessibilityRole="button"
      accessibilityState={{ expanded: selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.nutrientRow,
        selected ? styles.nutrientRowSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.nutrientTopRow}>
        {selected ? (
          <ChevronDown color={color.textMuted} size={18} strokeWidth={2.8} />
        ) : (
          <ChevronRight color={color.textMuted} size={18} strokeWidth={2.8} />
        )}
        <View style={styles.nutrientCopy}>
          <Text
            numberOfLines={1}
            style={[styles.nutrientLabel, { color: color.secondaryMetric }]}
          >
            {isComplete ? "Food weight" : "Resolved weight"}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={[styles.nutrientValue, { color: color.secondaryMetric }]}
        >
          {_formatWeightValue({ value: total })}
        </Text>
      </View>
      <View
        style={[
          styles.nutrientTrack,
          {
            backgroundColor: color.progressTrack,
          },
        ]}
      >
        <View
          style={[
            styles.nutrientFill,
            {
              backgroundColor: color.secondaryMetric,
              width: `${clampedProgress * 100}%`,
            },
          ]}
        />
      </View>
    </Pressable>
  );
}

function NutrientContributors({
  entries,
  nutrient,
  total,
}: {
  readonly entries: readonly FoodMealEntry[];
  readonly nutrient: NutrientDetail;
  readonly total: number;
}) {
  const contributionValueOrder = Order.mapInput(
    Order.flip(Order.Number),
    (contribution: FoodNutrientContribution) =>
      Reporting.getNutrientTotal({
        nutrientName: nutrient.nutrientName,
        totals: contribution.totals,
      })
  );
  const contributions = Array.sortBy(contributionValueOrder)(
    _calculateFoodNutrientContributions({ entries }).filter(
      (contribution) =>
        Reporting.getNutrientTotal({
          nutrientName: nutrient.nutrientName,
          totals: contribution.totals,
        }) > 0
    )
  );

  return (
    <View style={styles.contributors}>
      {Array.isReadonlyArrayNonEmpty(contributions) ? (
        contributions.map((contribution) => (
          <ContributionRow
            contribution={contribution}
            key={contribution.food.id}
            nutrient={nutrient}
            total={total}
          />
        ))
      ) : (
        <View style={styles.emptyContributors}>
          <Text style={styles.emptyContributorsText}>
            No foods contribute to this macro.
          </Text>
        </View>
      )}
    </View>
  );
}

function WeightContributors({
  entries,
  total,
}: {
  readonly entries: readonly FoodMealEntry[];
  readonly total: number;
}) {
  const contributionValueOrder = Order.mapInput(
    Order.flip(Order.Number),
    (contribution: FoodNutrientContribution) => contribution.quantityGrams
  );
  const contributions = Array.sortBy(contributionValueOrder)(
    _calculateFoodNutrientContributions({ entries }).filter(
      (contribution) => contribution.quantityGrams > 0
    )
  );

  return (
    <View style={styles.contributors}>
      {Array.isReadonlyArrayNonEmpty(contributions) ? (
        contributions.map((contribution) => (
          <WeightContributionRow
            contribution={contribution}
            key={contribution.food.id}
            total={total}
          />
        ))
      ) : (
        <View style={styles.emptyContributors}>
          <Text style={styles.emptyContributorsText}>
            No foods contribute to this weight.
          </Text>
        </View>
      )}
    </View>
  );
}

function ContributionRow({
  contribution,
  nutrient,
  total,
}: {
  readonly contribution: FoodNutrientContribution;
  readonly nutrient: NutrientDetail;
  readonly total: number;
}) {
  const value = Reporting.getNutrientTotal({
    nutrientName: nutrient.nutrientName,
    totals: contribution.totals,
  });
  const percent = total <= 0 ? 0 : value / total;
  const clampedPercent = Math.max(0, Math.min(1, percent));
  const percentLabel = formatNumber({
    maximumFractionDigits: 0,
    value: clampedPercent * 100,
  });
  const quantityLabel = `${formatNumber({
    maximumFractionDigits: contribution.quantityGrams < 10 ? 1 : 0,
    value: contribution.quantityGrams,
  })} g`;

  return (
    <View style={styles.contributionRow}>
      <View style={styles.contributionCopy}>
        <Text numberOfLines={1} style={styles.contributionName}>
          {contribution.food.name}
        </Text>
        <Text numberOfLines={1} style={styles.contributionDetail}>
          {contribution.food.brand === undefined
            ? quantityLabel
            : `${contribution.food.brand}, ${quantityLabel}`}
        </Text>
      </View>
      <View style={styles.contributionImpact}>
        <View style={styles.contributionValueRow}>
          <Text
            style={[styles.contributionPercent, { color: nutrient.colorValue }]}
          >
            ({percentLabel}%)
          </Text>
          <Text
            style={[styles.contributionValue, { color: nutrient.colorValue }]}
          >
            {_formatNutrientValue({
              unit: nutrient.unit,
              value,
            })}
          </Text>
        </View>
        <View style={styles.contributionTrack}>
          <View
            style={[
              styles.contributionFill,
              {
                backgroundColor: nutrient.colorValue,
                width: `${clampedPercent * 100}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

function WeightContributionRow({
  contribution,
  total,
}: {
  readonly contribution: FoodNutrientContribution;
  readonly total: number;
}) {
  const percent = total <= 0 ? 0 : contribution.quantityGrams / total;
  const clampedPercent = Math.max(0, Math.min(1, percent));
  const percentLabel = formatNumber({
    maximumFractionDigits: 0,
    value: clampedPercent * 100,
  });
  const quantityLabel = _formatWeightValue({
    value: contribution.quantityGrams,
  });

  return (
    <View style={styles.contributionRow}>
      <View style={styles.contributionCopy}>
        <Text numberOfLines={1} style={styles.contributionName}>
          {contribution.food.name}
        </Text>
        <Text numberOfLines={1} style={styles.contributionDetail}>
          {contribution.food.brand === undefined
            ? `${contribution.entries.length} entries`
            : contribution.food.brand}
        </Text>
      </View>
      <View style={styles.contributionImpact}>
        <View style={styles.contributionValueRow}>
          <Text
            style={[
              styles.contributionPercent,
              { color: color.secondaryMetric },
            ]}
          >
            ({percentLabel}%)
          </Text>
          <Text
            style={[styles.contributionValue, { color: color.secondaryMetric }]}
          >
            {quantityLabel}
          </Text>
        </View>
        <View style={styles.contributionTrack}>
          <View
            style={[
              styles.contributionFill,
              {
                backgroundColor: color.secondaryMetric,
                width: `${clampedPercent * 100}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

function _formatNutrientValue({
  unit,
  value,
}: {
  readonly unit: NutrientUnit;
  readonly value: number;
}) {
  return `${formatNumber({
    maximumFractionDigits: unit === "kcal" ? 0 : 1,
    value,
  })} ${unit}`;
}

function _formatWeightValue({ value }: { readonly value: number }) {
  return `${formatNumber({
    maximumFractionDigits: value > 0 && value < 10 ? 1 : 0,
    value,
  })}g`;
}

function _calculateFoodNutrientContributions({
  entries,
}: {
  readonly entries: readonly FoodMealEntry[];
}): readonly FoodNutrientContribution[] {
  return entries.reduce<readonly FoodNutrientContribution[]>(
    (contributions, entry) => {
      const entryTotals: Reporting.NutrientTotals = {
        carbsGrams: entry.nutrients.carbsGrams,
        energyKcal: entry.nutrients.energyKcal,
        fatGrams: entry.nutrients.fatGrams,
        fiberGrams: entry.nutrients.fiberGrams ?? 0,
        proteinGrams: entry.nutrients.proteinGrams,
        saltGrams: entry.nutrients.saltGrams ?? 0,
        saturatedFatGrams: entry.nutrients.saturatedFatGrams ?? 0,
        sugarGrams: entry.nutrients.sugarGrams ?? 0,
      };
      const previousContribution = contributions.find(
        (contribution) => contribution.food.id === entry.food.id
      );

      if (previousContribution === undefined) {
        const quantityGrams =
          mealEntryMassGrams({
            food: entry.food,
            mealEntry: entry.mealEntry,
          }) ?? 0;

        return [
          ...contributions,
          {
            entries: [entry],
            food: entry.food,
            quantityGrams,
            totals: entryTotals,
          },
        ];
      }

      return contributions.map((contribution) =>
        contribution.food.id === entry.food.id
          ? {
              ...contribution,
              entries: [...contribution.entries, entry],
              quantityGrams:
                contribution.quantityGrams +
                (mealEntryMassGrams({
                  food: entry.food,
                  mealEntry: entry.mealEntry,
                }) ?? 0),
              totals: Reporting.addNutrientTotals({
                left: contribution.totals,
                right: entryTotals,
              }),
            }
          : contribution
      );
    },
    []
  );
}

const styles = StyleSheet.create({
  estimateControl: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: color.hairline,
  },
  controlTitle: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.medium,
  },
  caption: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.sm,
    marginTop: spacing.xs,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    backgroundColor: color.bg,
  },
  content: {
    gap: 0,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
    backgroundColor: color.bg,
  },
  title: {
    ...textStyle.title2,
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  comparison: {
    marginTop: spacing.xl,
  },
  ratioRow: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: color.surface,
  },
  ratioValue: {
    ...textStyle.number,
  },
  nutrientList: {
    overflow: "hidden",
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  nutrientGroup: {
    borderBottomWidth: 1,
    borderBottomColor: color.sheetBorder,
  },
  secondaryMetricDivider: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: color.bg,
  },
  secondaryMetricDividerLine: {
    height: 1,
    flex: 1,
    backgroundColor: color.sheetBorder,
  },
  secondaryMetricDividerLabel: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
    textTransform: "uppercase",
  },
  nutrientRow: {
    minHeight: 76,
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    backgroundColor: color.surface,
  },
  nutrientRowSelected: {
    backgroundColor: color.surfaceRaised,
  },
  pressed: {
    opacity: 0.84,
  },
  nutrientTopRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  nutrientCopy: {
    minWidth: 0,
    flex: 1,
  },
  nutrientLabel: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
  nutrientValue: {
    maxWidth: 160,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
  nutrientTrack: {
    height: 6,
    overflow: "hidden",
    borderRadius: radius.pill,
  },
  nutrientFill: {
    height: "100%",
    borderRadius: radius.pill,
  },
  contributors: {
    borderTopWidth: 1,
    borderTopColor: color.sheetBorder,
    backgroundColor: color.field,
  },
  contributionRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: color.sheetBorder,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  contributionCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  contributionName: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
  contributionDetail: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  contributionImpact: {
    width: 136,
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  contributionValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  contributionValue: {
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
  contributionTrack: {
    width: "100%",
    height: 5,
    overflow: "hidden",
    borderRadius: radius.pill,
    backgroundColor: color.progressTrack,
  },
  contributionFill: {
    height: "100%",
    borderRadius: radius.pill,
  },
  contributionPercent: {
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.regular,
    lineHeight: tokens.type.lineHeight.xs,
  },
  emptyContributors: {
    minHeight: 96,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  emptyContributorsText: {
    color: color.textMuted,
    textAlign: "center",
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
});
