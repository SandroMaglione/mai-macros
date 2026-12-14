import { FoodCurrentPriceIndicator } from "@/components/nutrition/food-current-price-indicator";
import { FoodNutrientOverview } from "@/components/nutrition/food-nutrient-overview";
import {
  FoodSearchField,
  FoodSearchResults,
} from "@/components/nutrition/food-search";
import { QuantityAccuracySelect } from "@/components/nutrition/quantity-accuracy-select";
import { BackBar } from "@/components/ui/back-bar";
import { BottomActionBar } from "@/components/ui/bottom-action-bar";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/field";
import { InputSelect } from "@/components/ui/input-select";
import { ItemRow } from "@/components/ui/item-row";
import { LoadingView } from "@/components/ui/loading-view";
import { MetricChip } from "@/components/ui/metric-chip";
import { Notice } from "@/components/ui/notice";
import { PillButton } from "@/components/ui/pill-button";
import { PortionStrip } from "@/components/ui/portion-strip";
import { SectionHeader } from "@/components/ui/section-header";
import { useChildMachine, useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import {
  dayBackLabel,
  relativeDayName,
  shortDateLabel,
} from "@/lib/date-labels";
import * as FoodMeasurements from "@/lib/food-measurements";
import { formatLoggedFoodQuantity, formatNumber } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import { itemCountLabel, mealEntriesEnergyAmount } from "@/lib/meal-labels";
import {
  MealEvents,
  MealLoaderEvents,
  MealLoaderMachine,
  MealMachine,
  MealStates,
  findFoodUsage,
  findMealFoodUsage,
  type MealData,
} from "@/machines/meal-machine";
import {
  color,
  layout,
  portionColors,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import { Domain, Reporting } from "@mai/nutrition";
import { FoodSearchMachine } from "@mai/machines";
import { Array, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Check, ChartPie, PenLine, Plus, RotateCcw } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";

const MealRouteParams = Schema.Struct({
  dateKey: Domain.DateKey,
  foodId: Schema.optionalKey(Domain.FoodId),
  meal: Domain.MealId,
});

const recentFoodLimit = 6;

const accuracyLabels = {
  estimated: "Estimated",
  measured: "Measured",
  unspecified: null,
} as const satisfies Record<Domain.QuantityAccuracy, string | null>;

export default function MealRoute() {
  const routeParams = useSchemaLocalSearchParams(MealRouteParams);

  if (Option.isNone(routeParams)) {
    return <Redirect href="/" />;
  }

  return (
    <MealRouteLoader
      dateKey={routeParams.value.dateKey}
      foodId={routeParams.value.foodId ?? null}
      key={`${routeParams.value.dateKey}:${routeParams.value.meal}:${routeParams.value.foodId ?? ""}`}
      meal={routeParams.value.meal}
    />
  );
}

function MealRouteLoader({
  dateKey,
  foodId,
  meal,
}: {
  readonly dateKey: Domain.DateKey;
  readonly foodId: Domain.FoodId | null;
  readonly meal: Domain.MealId;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(MealLoaderMachine, { dateKey, foodId, meal })
  );
  const state = snapshot.state;

  if (state.path === "Ready") {
    return <ReadyMealRoute data={state.value.data} />;
  }

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <View style={styles.gutter}>
        <DayBackBar dateKey={dateKey} />
      </View>
      <View style={styles.centered}>
        {state.path === "Failed" ? (
          <>
            <Notice
              message={state.value.message}
              title="Meal unavailable"
              tone="danger"
            />
            <Button
              icon={RotateCcw}
              onPress={() => {
                send(MealLoaderEvents.Reload());
              }}
              variant="secondary"
            >
              Try again
            </Button>
          </>
        ) : (
          <LoadingView message="Loading meal" />
        )}
      </View>
    </SafeAreaView>
  );
}

function ReadyMealRoute({ data }: { readonly data: MealData }) {
  const [snapshot, send, machine] = useMachine(() =>
    MachineAtoms.make(MealMachine, data)
  );
  const {
    addedFoodIds,
    confirmation,
    dateKey,
    foods,
    foodUsage,
    meal,
    mealEntries,
    mealLabel,
    notice,
    portionId,
    quantityAccuracy,
    quantityAmount,
    quantityUnit,
  } = snapshot.value;
  const foodSearch = machine.child(FoodSearchMachine.FoodSearchChild);
  const selectedFood = MealStates.get(snapshot, "Logging.Quantity").pipe(
    Option.map((quantity) => quantity.selectedFood),
    Option.getOrNull
  );
  const disabled =
    MealStates.matches(snapshot, "Logging.Quantity.Submitting") ||
    MealStates.matches(snapshot, "Logging.QuickAdding");
  const quickAddingFoodId = MealStates.get(
    snapshot,
    "Logging.QuickAdding"
  ).pipe(
    Option.map((state) => state.food.id),
    Option.getOrNull
  );

  if (selectedFood === null) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <FoodSearchResults
          disabled={disabled}
          emptyFoodsText="No foods yet. Add one with New food, or ask your agent."
          emptySearchText="No match. Add it with New food, or ask your agent."
          foodSearch={foodSearch}
          getPrimaryLabel={(food) => {
            const mealHistory = findMealFoodUsage({
              foodId: food.id,
              foodUsage,
              meal,
            });
            const nutrients =
              mealHistory === undefined
                ? undefined
                : FoodMeasurements.nutrientsFromLoggedQuantity({
                    food,
                    quantity: mealHistory.latestQuantity,
                  });

            return nutrients === undefined
              ? undefined
              : `${formatNumber({ maximumFractionDigits: 0, value: nutrients.energyKcal })} kcal`;
          }}
          getSecondaryLabel={(food) => {
            const mealHistory = findMealFoodUsage({
              foodId: food.id,
              foodUsage,
              meal,
            });

            return mealHistory === undefined
              ? undefined
              : formatLoggedFoodQuantity({
                  quantity: mealHistory.latestQuantity,
                });
          }}
          header={
            <MealHeader
              addedFoodIds={addedFoodIds}
              confirmation={confirmation}
              dateKey={dateKey}
              disabled={disabled}
              foodSearch={foodSearch}
              foodUsage={foodUsage}
              foods={foods}
              meal={meal}
              mealEntries={mealEntries}
              mealLabel={mealLabel}
              notice={notice}
              onQuickAdd={(food) => {
                send(MealEvents.QuickAdd({ food }));
              }}
              quickAddingFoodId={quickAddingFoodId}
            />
          }
        />
      </SafeAreaView>
    );
  }

  const submitDisabled = disabled || quantityAmount.trim() === "";
  const selectedMealUsage = findFoodUsage({
    foodId: selectedFood.id,
    foodUsage,
  })?.meals.find((usage) => usage.mealId === meal);
  const selectedPortion =
    portionId === null
      ? undefined
      : selectedFood.portions.find((portion) => portion.id === portionId);
  const measureOptions = [
    ...FoodMeasurements.availableMeasurementUnits({ food: selectedFood }).map(
      (unit) => ({
        _tag: "MeasurementUnit" as const,
        label: unit === "l" ? "L" : unit,
        unit,
        value: `unit:${unit}`,
      })
    ),
    ...selectedFood.portions.map((portion) => ({
      _tag: "Portion" as const,
      label: portion.name,
      portionId: portion.id,
      value: `portion:${portion.id}`,
    })),
  ];

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <View style={styles.gutter}>
          <BackBar
            accessibilityLabel={`Back to ${mealLabel}`}
            label={mealLabel}
            onPress={() => {
              send(MealEvents.ClearSelectedFood());
            }}
          />
        </View>
        {notice === null ? null : (
          <View style={styles.gutter}>
            <Notice message={notice} tone="danger" />
          </View>
        )}
        <ScrollView
          contentContainerStyle={styles.quantityBody}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={styles.screen}
        >
          <NumberField
            accessibilityLabel={`${mealLabel} quantity in ${selectedPortion?.name ?? (quantityUnit === "l" ? "L" : quantityUnit)}`}
            autoFocus
            editable={!disabled}
            label="Amount"
            onChangeText={(value) => {
              send(MealEvents.ChangeQuantity({ quantityAmount: value }));
            }}
            placeholder={selectedPortion === undefined ? "150" : "1"}
            rightElement={
              <InputSelect
                disabled={disabled}
                onSelect={(value) => {
                  const selectedOption = measureOptions.find(
                    (option) => option.value === value
                  );

                  if (selectedOption?._tag === "MeasurementUnit") {
                    send(
                      MealEvents.SelectMeasurementUnit({
                        unit: selectedOption.unit,
                      })
                    );
                  } else if (selectedOption?._tag === "Portion") {
                    send(
                      MealEvents.SelectPortion({
                        portionId: selectedOption.portionId,
                      })
                    );
                  }
                }}
                options={measureOptions}
                selectedValue={
                  selectedPortion === undefined
                    ? `unit:${quantityUnit}`
                    : `portion:${selectedPortion.id}`
                }
                title="Measure amount as"
              />
            }
            selectTextOnFocus
            value={quantityAmount}
          />
          <FoodNutrientOverview
            brand={selectedFood.brand}
            name={selectedFood.name}
            nutrients={FoodMeasurements.loggedQuantityFromForm({
              food: selectedFood,
              portionId,
              quantityAmount,
              quantityUnit,
            }).pipe(
              Option.match({
                onNone: () => undefined,
                onSome: (quantity) =>
                  FoodMeasurements.nutrientsFromLoggedQuantity({
                    food: selectedFood,
                    quantity,
                  }),
              })
            )}
            secondaryLabel={
              selectedMealUsage === undefined
                ? undefined
                : `${formatLoggedFoodQuantity({ quantity: selectedMealUsage.latestQuantity })} previous`
            }
          />
          <QuantityAccuracySelect
            accuracy={quantityAccuracy}
            change={(accuracy) => {
              send(MealEvents.ChangeAccuracy({ accuracy }));
            }}
            disabled={disabled}
          />
        </ScrollView>
        <BottomActionBar>
          <Button
            accessibilityLabel={`Add food to ${mealLabel}`}
            disabled={submitDisabled}
            icon={Check}
            loading={disabled}
            onPress={() => {
              send(MealEvents.Submit());
            }}
            style={styles.fill}
          >
            Add to {mealLabel}
          </Button>
        </BottomActionBar>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

function MealHeader({
  addedFoodIds,
  confirmation,
  dateKey,
  disabled,
  foodSearch,
  foodUsage,
  foods,
  meal,
  mealEntries,
  mealLabel,
  notice,
  onQuickAdd,
  quickAddingFoodId,
}: {
  readonly addedFoodIds: readonly Domain.FoodId[];
  readonly confirmation: string | null;
  readonly dateKey: Domain.DateKey;
  readonly disabled: boolean;
  readonly foodSearch: Parameters<typeof FoodSearchField>[0]["foodSearch"];
  readonly foodUsage: MealData["foodUsage"];
  readonly foods: readonly Domain.Food[];
  readonly meal: Domain.MealId;
  readonly mealEntries: readonly Domain.MealEntry[];
  readonly mealLabel: string;
  readonly notice: string | null;
  readonly onQuickAdd: (food: Domain.Food) => void;
  readonly quickAddingFoodId: Domain.FoodId | null;
}) {
  const [search, sendSearch] = useChildMachine(foodSearch);
  const searching = Option.match(search, {
    onNone: () => false,
    onSome: (current) => current.value.query.trim() !== "",
  });
  const entries = mealEntries.map((mealEntry) => {
    const food =
      mealEntry.kind === "catalog"
        ? foods.find((candidate) => candidate.id === mealEntry.foodId)
        : undefined;
    const energy = Reporting.resolveMealEntryNutrients({
      food,
      mealEntry,
    }).energyKcal;

    return { energy, food, mealEntry };
  });
  const recentFoods = foods
    .flatMap((food) => {
      const usage = findMealFoodUsage({ foodId: food.id, foodUsage, meal });

      return usage === undefined ? [] : [{ food, usage }];
    })
    .sort(
      (left, right) =>
        right.usage.latestUsedAt.epochMilliseconds -
        left.usage.latestUsedAt.epochMilliseconds
    )
    .slice(0, recentFoodLimit);
  const totalEnergy = Array.isReadonlyArrayNonEmpty(mealEntries)
    ? mealEntriesEnergyAmount({ foods, mealEntries })
    : null;

  return (
    <View style={styles.header}>
      <DayBackBar dateKey={dateKey} />

      {searching ? null : (
        <View style={styles.total}>
          <View style={styles.titleRow}>
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={styles.title}
            >
              {mealLabel}
            </Text>
            <Pressable
              accessibilityHint="Opens every nutrient, weight, cost and the comparison with past meals"
              accessibilityLabel={`${mealLabel} nutrients and details`}
              accessibilityRole="button"
              onPress={() => {
                router.push({
                  pathname: "/days/[dateKey]/meals/[meal]/details",
                  params: { dateKey, meal },
                });
              }}
              style={({ pressed }) => [
                styles.detailsButton,
                pressed ? styles.pressed : null,
              ]}
            >
              <ChartPie color={color.accent} size={22} strokeWidth={1.9} />
            </Pressable>
          </View>
          {totalEnergy === null ? (
            <Text style={styles.emptyHint}>
              Nothing logged yet. Search or pick a recent food below.
            </Text>
          ) : (
            <>
              <Text
                accessibilityLabel={`${totalEnergy} kilocalories, ${itemCountLabel({ count: mealEntries.length })}`}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.4}
                numberOfLines={1}
                style={styles.hero}
              >
                {totalEnergy}
                <Text style={styles.heroUnit}> kcal</Text>
              </Text>
              <PortionStrip
                segments={entries.map(({ energy, mealEntry }, index) => ({
                  colorValue:
                    portionColors[index % portionColors.length] ?? color.accent,
                  key: mealEntry.id,
                  weight: energy._tag === "Unknown" ? 0 : energy.value,
                }))}
              />
            </>
          )}
        </View>
      )}

      {notice === null ? null : <Notice message={notice} tone="danger" />}
      {confirmation === null ? null : (
        <Notice message={confirmation} tone="success" />
      )}

      {searching || !Array.isReadonlyArrayNonEmpty(entries) ? null : (
        <View>
          {entries.map(({ energy, food, mealEntry }, index) => {
            const accuracy =
              mealEntry.kind === "one-off"
                ? "One-off"
                : accuracyLabels[mealEntry.quantityAccuracy];
            const quantity =
              mealEntry.kind === "one-off"
                ? mealEntry.amountDescription
                : formatLoggedFoodQuantity({ quantity: mealEntry.quantity });
            const detail = [quantity, accuracy]
              .filter((part): part is string => part !== null && part !== "")
              .join(" · ");
            const name =
              mealEntry.kind === "one-off"
                ? mealEntry.name
                : (food?.name ?? "Unknown food");
            const value =
              energy._tag === "Unknown"
                ? "—"
                : `${energy._tag === "Estimated" ? "≈ " : ""}${formatNumber({ maximumFractionDigits: 0, value: energy.value })}`;

            return (
              <ItemRow
                accessibilityHint={
                  mealEntry.kind === "one-off"
                    ? "Edits this one-off entry"
                    : "Edits the amount or removes this food"
                }
                accessibilityLabel={`${name}, ${detail}, ${value} kilocalories`}
                accessory={
                  mealEntry.kind === "one-off" ? undefined : (
                    <FoodCurrentPriceIndicator food={food} />
                  )
                }
                detail={detail}
                divider={index > 0}
                key={mealEntry.id}
                markerColor={portionColors[index % portionColors.length]}
                onPress={() => {
                  if (mealEntry.kind === "one-off") {
                    router.push({
                      pathname: "/days/[dateKey]/meals/[meal]/one-off",
                      params: { dateKey, meal, mealEntryId: mealEntry.id },
                    });
                    return;
                  }

                  router.push({
                    pathname:
                      "/days/[dateKey]/meals/[meal]/entries/[mealEntryId]/edit",
                    params: { dateKey, meal, mealEntryId: mealEntry.id },
                  });
                }}
                title={name}
                value={value}
              />
            );
          })}
        </View>
      )}

      <View style={styles.add}>
        <FoodSearchField disabled={disabled} foodSearch={foodSearch} />
        <View style={styles.addActions}>
          <MetricChip
            accessibilityHint="Logs something without a saved food"
            accessibilityLabel="One-off entry"
            disabled={disabled}
            icon={PenLine}
            label="One-off entry"
            onPress={() => {
              router.push({
                pathname: "/days/[dateKey]/meals/[meal]/one-off",
                params: { dateKey, meal },
              });
            }}
            style={styles.fill}
          />
          <MetricChip
            accessibilityHint="Creates a food and returns to this meal"
            accessibilityLabel="New food"
            disabled={disabled}
            icon={Plus}
            label="New food"
            onPress={() => {
              router.replace({
                pathname: "/foods/new",
                params: { dateKey, meal },
              });
            }}
            style={styles.fill}
          />
        </View>
      </View>

      {searching || !Array.isReadonlyArrayNonEmpty(recentFoods) ? null : (
        <View>
          <SectionHeader title={`Recent in ${mealLabel}`} />
          {recentFoods.map(({ food, usage }, index) => {
            const added = addedFoodIds.includes(food.id);
            const nutrients = FoodMeasurements.nutrientsFromLoggedQuantity({
              food,
              quantity: usage.latestQuantity,
            });
            const amountLabel = `${usage.latestQuantityAccuracy === "estimated" ? "≈ " : ""}${formatLoggedFoodQuantity({ quantity: usage.latestQuantity })}`;

            return (
              <View
                key={food.id}
                style={[styles.recentRow, index > 0 ? styles.divider : null]}
              >
                <Pressable
                  accessibilityHint="Opens the amount"
                  accessibilityLabel={`${food.name}, ${amountLabel}`}
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={() => {
                    sendSearch(
                      FoodSearchMachine.FoodSearchEvents.SelectFood({
                        foodId: food.id,
                      })
                    );
                  }}
                  style={({ pressed }) => [
                    styles.recentCopy,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text numberOfLines={1} style={styles.recentName}>
                    {food.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.recentDetail}>
                    {amountLabel}
                    {nutrients === undefined
                      ? ""
                      : ` · ${formatNumber({ maximumFractionDigits: 0, value: nutrients.energyKcal })} kcal`}
                  </Text>
                </Pressable>
                <PillButton
                  accessibilityLabel={`Add ${food.name}, ${amountLabel}`}
                  disabled={disabled}
                  icon={added ? Check : Plus}
                  loading={quickAddingFoodId === food.id}
                  onPress={() => {
                    onQuickAdd(food);
                  }}
                  variant={added ? "primary" : "secondary"}
                />
              </View>
            );
          })}
        </View>
      )}

      <SectionHeader title={searching ? "Results" : "All foods"} />
    </View>
  );
}

function DayBackBar({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return (
    <BackBar
      detail={
        relativeDayName({ dateKey }) === null
          ? undefined
          : shortDateLabel({ dateKey })
      }
      label={dayBackLabel({ dateKey })}
      onPress={() => {
        if (router.canGoBack()) {
          router.back();
          return;
        }

        router.replace({ pathname: "/days/[dateKey]", params: { dateKey } });
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  gutter: {
    paddingHorizontal: spacing.gutter,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.gutter,
  },
  fill: {
    flex: 1,
  },
  header: {
    gap: spacing.lg,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  total: {
    gap: spacing.md,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  title: {
    ...textStyle.title2,
    flexShrink: 1,
  },
  detailsButton: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
    backgroundColor: color.accentSoft,
  },
  hero: {
    ...textStyle.hero,
    fontVariant: ["tabular-nums"],
  },
  heroUnit: {
    ...textStyle.heading,
    color: color.textMuted,
  },
  emptyHint: {
    ...textStyle.small,
  },
  add: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  addActions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  recentRow: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  recentCopy: {
    minHeight: layout.rowHeight,
    minWidth: 0,
    flex: 1,
    justifyContent: "center",
    gap: spacing.xxs,
  },
  recentName: {
    ...textStyle.bodyStrong,
  },
  recentDetail: {
    ...textStyle.small,
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.72,
  },
  quantityBody: {
    gap: spacing.xl,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
});
