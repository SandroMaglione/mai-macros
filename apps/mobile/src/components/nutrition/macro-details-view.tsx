import { nutrientTargetLabels } from "@/lib/nutrient-target-label";
import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { BackBar } from "@/components/ui/back-bar";
import { MealComparison } from "@/components/nutrition/meal-comparison";
import { Notice } from "@/components/ui/notice";
import { Row } from "@/components/ui/row";
import { SectionHeader } from "@/components/ui/section-header";
import { Surface } from "@/components/ui/surface";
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
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import * as Utils from "@mai/nutrition/utils";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Order } from "effect";
import { router } from "expo-router";
import { RotateCcw } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

const FoodWeightMetricName = "foodWeightGrams";
const FoodCostMetricName = "foodCostEur";

type NutrientUnit = "g" | "kcal";

type NutrientDetail = {
  readonly colorValue: string;
  readonly label: string;
  readonly nutrientName: Reporting.NutrientName;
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

const macroDetails = [
  {
    colorValue: color.nutritionEnergy,
    label: "Calories",
    nutrientName: "energyKcal",
    unit: "kcal",
  },
  {
    colorValue: color.nutritionProtein,
    label: "Protein",
    nutrientName: "proteinGrams",
    unit: "g",
  },
  {
    colorValue: color.nutritionCarbs,
    label: "Carbs",
    nutrientName: "carbsGrams",
    unit: "g",
  },
  {
    colorValue: color.nutritionFat,
    label: "Fat",
    nutrientName: "fatGrams",
    unit: "g",
  },
] as const satisfies readonly NutrientDetail[];

const secondaryNutrientDetails = [
  {
    colorValue: color.nutritionFiber,
    label: "Fiber",
    nutrientName: "fiberGrams",
    unit: "g",
  },
  {
    colorValue: color.nutritionSugar,
    label: "Sugar",
    nutrientName: "sugarGrams",
    unit: "g",
  },
  {
    colorValue: color.nutritionSalt,
    label: "Saturated fat",
    nutrientName: "saturatedFatGrams",
    unit: "g",
  },
  {
    colorValue: color.nutritionSalt,
    label: "Salt",
    nutrientName: "saltGrams",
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
        Meal details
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
  const { includeEstimates, moreNutrients, selectedMetricName } =
    snapshot.value;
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
  const ratioUnresolved =
    weightTotals.resolvedEntriesCount !== weightTotals.entriesCount ||
    nutrition.coverage.energyKcal < nutrition.entriesCount ||
    gramsPerCalorie === null;
  const ratio = ratioUnresolved
    ? "—"
    : `${nutrition.estimatedCoverage.energyKcal > 0 ? "≈ " : ""}${formatNumber({ maximumFractionDigits: gramsPerCalorie < 1 ? 2 : 1, value: gramsPerCalorie })}`;
  const weightComplete =
    weightTotals.resolvedEntriesCount === weightTotals.entriesCount;
  const costComplete =
    costTotals.resolvedEntriesCount === costTotals.entriesCount;
  const groupProps = {
    entries,
    includeEstimates,
    nutrition,
    onSelect: (metricName: Reporting.NutrientName) => {
      send(MacroDetailsSelectionEvents.SelectMetric({ metricName }));
    },
    plan,
    selectedMetricName,
    totals,
    withTarget,
  };

  return (
    <View>
      {withTarget ? <SectionHeader title="Nutrients" /> : null}
      <Row
        divider={false}
        title="Include estimates"
        trailing={
          <Switch
            accessibilityLabel="Include estimates"
            onValueChange={() => {
              send(MacroDetailsSelectionEvents.ToggleEstimates());
            }}
            trackColor={{ true: color.accent }}
            value={includeEstimates}
          />
        }
      />

      {withTarget ? (
        <>
          <Surface padded="rows" style={styles.group}>
            <NutrientRows {...groupProps} details={secondaryNutrientDetails} />
          </Surface>
          <View style={styles.section}>
            <SectionHeader title="Calories and macros" />
          </View>
          <Surface padded="rows">
            <NutrientRows {...groupProps} details={macroDetails} />
          </Surface>
        </>
      ) : (
        <>
          <Surface padded="rows" style={styles.group}>
            <NutrientRows {...groupProps} details={macroDetails} />
          </Surface>
          <Surface padded="rows" style={styles.group}>
            <Row
              accessibilityLabel="More nutrients: fiber, sugar, saturated fat and salt"
              chevron={moreNutrients ? "up" : "down"}
              detail="Fiber, sugar, saturated fat and salt"
              divider={false}
              expanded={moreNutrients}
              onPress={() => {
                send(MacroDetailsSelectionEvents.ToggleMoreNutrients());
              }}
              title="More nutrients"
            />
            {moreNutrients ? (
              <View style={styles.divided}>
                <NutrientRows
                  {...groupProps}
                  details={secondaryNutrientDetails}
                />
              </View>
            ) : null}
          </Surface>
        </>
      )}

      <View style={styles.section}>
        <SectionHeader title="Secondary metrics" />
      </View>
      <Surface padded="rows">
        <Row
          accessibilityLabel={
            ratioUnresolved
              ? "Weight per calorie unavailable"
              : `Weight per calorie ${ratio} grams per kilocalorie`
          }
          detail={
            ratioUnresolved && nutrition.entriesCount > 0
              ? "Needs the weight and calories of every food"
              : null
          }
          divider={false}
          title="Weight / calorie"
          unit="g/kcal"
          value={ratio}
        />
        <Row
          accessibilityLabel={`${weightComplete ? "Food" : "Resolved food"} weight details`}
          below={
            selectedMetricName === FoodWeightMetricName ? (
              <WeightContributors
                entries={entries}
                total={weightTotals.quantityGrams}
              />
            ) : null
          }
          chevron={selectedMetricName === FoodWeightMetricName ? "up" : "down"}
          divider
          expanded={selectedMetricName === FoodWeightMetricName}
          onPress={() => {
            send(
              MacroDetailsSelectionEvents.SelectMetric({
                metricName: FoodWeightMetricName,
              })
            );
          }}
          title={weightComplete ? "Food weight" : "Resolved weight"}
          value={`${_formatWeightValue({ value: weightTotals.quantityGrams })}${weightComplete ? "" : "+"}`}
        />
        <Row
          accessibilityLabel={`${costComplete ? "Food" : "Resolved food"} cost details`}
          below={
            selectedMetricName === FoodCostMetricName ? (
              <CostContributors
                entries={entries}
                totalMinor={costTotals.costMinorByCurrency.EUR}
              />
            ) : null
          }
          chevron={selectedMetricName === FoodCostMetricName ? "up" : "down"}
          divider
          expanded={selectedMetricName === FoodCostMetricName}
          onPress={() => {
            send(
              MacroDetailsSelectionEvents.SelectMetric({
                metricName: FoodCostMetricName,
              })
            );
          }}
          title={costComplete ? "Food cost" : "Resolved cost"}
          value={`${formatCurrencyMinor({ currency: "EUR", minorValue: costTotals.costMinorByCurrency.EUR })}${costComplete ? "" : "+"}`}
        />
      </Surface>
    </View>
  );
}

function NutrientRows({
  details,
  entries,
  includeEstimates,
  nutrition,
  onSelect,
  plan,
  selectedMetricName,
  totals,
  withTarget,
}: {
  readonly details: readonly NutrientDetail[];
  readonly entries: readonly FoodMealEntry[];
  readonly includeEstimates: boolean;
  readonly nutrition: Reporting.MealEntriesNutrientTotals;
  readonly onSelect: (metricName: Reporting.NutrientName) => void;
  readonly plan: Domain.Plan;
  readonly selectedMetricName: string | null;
  readonly totals: Reporting.NutrientTotals;
  readonly withTarget: boolean;
}) {
  return details.map((nutrient, index) => {
    const selected = selectedMetricName === nutrient.nutrientName;
    const total = Reporting.getNutrientTotal({
      nutrientName: nutrient.nutrientName,
      totals,
    });

    return (
      <NutrientRow
        below={
          selected ? (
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
          ) : null
        }
        divider={index > 0}
        estimated={
          nutrition.missing[nutrient.nutrientName] > 0 ||
          (includeEstimates &&
            nutrition.estimatedCoverage[nutrient.nutrientName] > 0)
        }
        key={nutrient.nutrientName}
        nutrient={nutrient}
        onPress={() => {
          onSelect(nutrient.nutrientName);
        }}
        selected={selected}
        target={
          withTarget
            ? Reporting.getPlanNutrientTarget({
                nutrientName: nutrient.nutrientName,
                plan,
              })
            : undefined
        }
        total={total}
        unknown={
          nutrition.coverage[nutrient.nutrientName] === 0 &&
          nutrition.entriesCount > 0
        }
      />
    );
  });
}

function NutrientRow({
  below,
  divider,
  estimated,
  nutrient,
  onPress,
  selected,
  target,
  total,
  unknown,
}: {
  readonly below: ReactNode;
  readonly divider: boolean;
  readonly estimated: boolean;
  readonly nutrient: NutrientDetail;
  readonly onPress: () => void;
  readonly selected: boolean;
  readonly target: Reporting.NutrientTarget | undefined;
  readonly total: number;
  readonly unknown: boolean;
}) {
  const evaluation =
    target === undefined || unknown
      ? undefined
      : Reporting.evaluateNutrientTarget({ target, value: total });
  const difference =
    evaluation === undefined || evaluation.status === "inside"
      ? null
      : `${evaluation.deltaFromTarget > 0 ? "+" : "−"}${_formatNutrientValue({ unit: nutrient.unit, value: Math.abs(evaluation.deltaFromTarget) })}`;
  const rule =
    target === undefined
      ? null
      : `${nutrientTargetLabels[target.semantics].label} ${_formatNutrientValue({ unit: nutrient.unit, value: target.amount })}`;
  const value = unknown
    ? "—"
    : `${estimated ? "≈ " : ""}${_formatNutrientValue({ unit: nutrient.unit, value: total })}`;

  return (
    <Row
      accessibilityLabel={[nutrient.label, value, rule, difference]
        .filter((part): part is string => part !== null)
        .join(", ")}
      alert={difference}
      below={below}
      chevron={selected ? "up" : "down"}
      detail={rule}
      divider={divider}
      expanded={selected}
      onPress={onPress}
      title={nutrient.label}
      titleColor={nutrient.colorValue}
      value={value}
    />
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
          <Text style={[styles.contributionPercent, { color: color.cool }]}>
            ({percentLabel}%)
          </Text>
          <Text style={[styles.contributionValue, { color: color.cool }]}>
            {value}
          </Text>
        </View>
        <View style={styles.contributionTrack}>
          <View
            style={[
              styles.contributionFill,
              {
                backgroundColor: color.cool,
                width: `${progress * 100}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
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
  })} g`;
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
  centered: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.gutter,
    backgroundColor: color.bg,
  },
  content: {
    gap: 0,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xs,
    paddingBottom: spacing.section,
    backgroundColor: color.bg,
  },
  title: {
    ...textStyle.title,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  comparison: {
    marginTop: spacing.lg,
  },
  group: {
    marginTop: spacing.md,
  },
  section: {
    marginTop: spacing.xl,
  },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  contributors: {
    overflow: "hidden",
    borderRadius: radius.chip,
    backgroundColor: color.field,
  },
  contributionRow: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: color.rule,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  contributionCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  contributionName: {
    ...textStyle.bodyStrong,
    fontSize: textStyle.action.fontSize,
  },
  contributionDetail: {
    ...textStyle.caption,
  },
  contributionImpact: {
    width: 120,
    alignItems: "flex-end",
    gap: spacing.xs + 2,
  },
  contributionValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  contributionValue: {
    ...textStyle.number,
    fontSize: textStyle.action.fontSize,
  },
  contributionTrack: {
    width: "100%",
    height: 5,
    overflow: "hidden",
    borderRadius: radius.xs / 2,
    backgroundColor: color.progressTrack,
  },
  contributionFill: {
    height: "100%",
  },
  contributionPercent: {
    ...textStyle.caption,
  },
  emptyContributors: {
    minHeight: layout.rowHeight,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  emptyContributorsText: {
    ...textStyle.small,
    textAlign: "center",
  },
});
