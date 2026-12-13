import { QuantityAccuracySelect } from "@/components/nutrition/quantity-accuracy-select";
import { FoodNutrientOverview } from "@/components/nutrition/food-nutrient-overview";
import {
  FoodSearchField,
  FoodSearchResults,
} from "@/components/nutrition/food-search";
import { AppScreen } from "@/components/ui/app-screen";
import { BottomActionBar } from "@/components/ui/bottom-action-bar";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { InputSelect } from "@/components/ui/input-select";
import { LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { PillButton } from "@/components/ui/pill-button";
import { useChildMachine, useMachine } from "@/hooks/use-machine";
import * as FoodMeasurements from "@/lib/food-measurements";
import { formatLoggedFoodQuantity, formatNumber } from "@/lib/format";
import {
  itemCountLabel,
  mealEntriesEnergyLabel,
  previousMealTitle,
  usualMealFrequency,
  usualMealTitle,
} from "@/lib/meal-repeat-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import {
  AddMealFoodEvents,
  AddMealFoodLoaderMachine,
  AddMealFoodMachine,
  AddMealFoodStates,
  findFoodUsage,
  findMealFoodUsage,
  type AddMealFoodData,
  type RepeatMealSource,
} from "@/machines/add-meal-food-machine";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import { Domain, type MealRepeats } from "@mai/nutrition";
import { FoodSearchMachine } from "@mai/machines";
import { Array, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Check, ChevronLeft, PenLine, Plus } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

const AddMealFoodRouteParams = Schema.Struct({
  dateKey: Domain.DateKey,
  foodId: Schema.optionalKey(Domain.FoodId),
  meal: Domain.MealId,
});

export default function AddMealFoodRoute() {
  const routeParams = useSchemaLocalSearchParams(AddMealFoodRouteParams);

  if (Option.isNone(routeParams)) {
    return <Redirect href="/" />;
  }

  return (
    <AddMealFoodRouteLoader
      dateKey={routeParams.value.dateKey}
      foodId={routeParams.value.foodId ?? null}
      meal={routeParams.value.meal}
    />
  );
}

function AddMealFoodRouteLoader({
  dateKey,
  foodId,
  meal,
}: {
  readonly dateKey: Domain.DateKey;
  readonly foodId: Domain.FoodId | null;
  readonly meal: Domain.MealId;
}) {
  const [snapshot] = useMachine(() =>
    MachineAtoms.make(AddMealFoodLoaderMachine, { dateKey, foodId, meal })
  );
  const state = snapshot.state;

  if (
    state.path === "Loading" ||
    state.path === "Redirecting" ||
    state.path === "Redirected"
  ) {
    return (
      <AppScreen contentStyle={styles.centered}>
        <LoadingView message="Loading meal" />
      </AppScreen>
    );
  }

  if (state.path === "Failed") {
    return (
      <AppScreen contentStyle={styles.centered}>
        <Notice message={state.value.message} tone="danger" />
        <Button
          onPress={() => {
            _replacePath("/");
          }}
          variant="secondary"
        >
          Go home
        </Button>
      </AppScreen>
    );
  }

  return <ReadyAddMealFoodRoute data={state.value.data} />;
}

function ReadyAddMealFoodRoute({ data }: { readonly data: AddMealFoodData }) {
  const [snapshot, send, machine] = useMachine(() =>
    MachineAtoms.make(AddMealFoodMachine, data)
  );
  const {
    addedFoodIds,
    confirmation,
    dateKey,
    foods,
    foodUsage,
    meal,
    mealLabel,
    notice,
    repeat,
    portionId,
    quantityAccuracy,
    quantityAmount,
    quantityUnit,
  } = snapshot.value;
  const foodSearch = machine.child(FoodSearchMachine.FoodSearchChild);
  const selectedFood = AddMealFoodStates.get(snapshot, "Logging.Quantity").pipe(
    Option.map((quantity) => quantity.selectedFood),
    Option.getOrNull
  );
  const disabled =
    AddMealFoodStates.matches(snapshot, "Logging.Quantity.Submitting") ||
    AddMealFoodStates.matches(snapshot, "Logging.Quantity.Submitted") ||
    AddMealFoodStates.matches(snapshot, "Logging.QuickAdding") ||
    AddMealFoodStates.matches(snapshot, "Logging.Repeating") ||
    AddMealFoodStates.matches(snapshot, "Logging.Repeated");
  const quickAddingFoodId = AddMealFoodStates.get(
    snapshot,
    "Logging.QuickAdding"
  ).pipe(
    Option.map((state) => state.food.id),
    Option.getOrNull
  );
  const repeatingSource = AddMealFoodStates.get(
    snapshot,
    "Logging.Repeating"
  ).pipe(
    Option.map((state) => state.source),
    Option.getOrNull
  );
  const canClearSelectedFood = AddMealFoodStates.matches(
    snapshot,
    "Logging.Quantity.Entering"
  );
  const submitDisabled =
    disabled || selectedFood === null || quantityAmount.trim() === "";
  const selectedFoodUsage =
    selectedFood === null
      ? undefined
      : findFoodUsage({
          foodId: selectedFood.id,
          foodUsage,
        });
  const selectedMealUsage = selectedFoodUsage?.meals.find(
    (usage) => usage.mealId === meal
  );
  const selectedFoodQuantityLabel =
    selectedFoodUsage === undefined || selectedMealUsage === undefined
      ? undefined
      : `${formatLoggedFoodQuantity({
          quantity: selectedMealUsage.latestQuantity,
        })} previous`;
  const selectedFoodNutrients =
    selectedFood === null
      ? undefined
      : FoodMeasurements.loggedQuantityFromForm({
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
        );

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={selectedFood === null ? ["top", "bottom"] : ["top"]}
      >
        <AppHeader
          embedded
          leading={
            <IconButton
              accessibilityLabel={
                canClearSelectedFood
                  ? "Back to food selection"
                  : `Back to ${dateKey}`
              }
              icon={ChevronLeft}
              onPress={() => {
                if (canClearSelectedFood) {
                  send(AddMealFoodEvents.ClearSelectedFood());
                  return;
                }

                _replacePath({
                  pathname: "/days/[dateKey]",
                  params: {
                    dateKey,
                  },
                });
              }}
              variant="ghost"
            />
          }
          shadow
          style={selectedFood === null ? styles.searchHeader : undefined}
          title={selectedFood === null ? `Add to ${mealLabel}` : mealLabel}
          trailing={
            selectedFood === null ? undefined : (
              <IconButton
                accessibilityLabel={`Add food to ${mealLabel}`}
                disabled={submitDisabled}
                icon={Check}
                onPress={() => {
                  send(AddMealFoodEvents.Submit());
                }}
                variant="ghost"
              />
            )
          }
        />

        {notice === null ? null : (
          <Notice message={notice} tone="danger" style={styles.notice} />
        )}

        {selectedFood === null ? (
          <View style={styles.searchBody}>
            <FoodSearchResults
              header={
                <AddFoodListHeader
                  addedFoodIds={addedFoodIds}
                  confirmation={confirmation}
                  dateKey={dateKey}
                  disabled={disabled}
                  foodSearch={foodSearch}
                  foodUsage={foodUsage}
                  foods={foods}
                  meal={meal}
                  mealLabel={mealLabel}
                  onQuickAdd={(food) => {
                    send(AddMealFoodEvents.QuickAdd({ food }));
                  }}
                  onRepeat={(source) => {
                    send(AddMealFoodEvents.RepeatMeal({ source }));
                  }}
                  quickAddingFoodId={quickAddingFoodId}
                  repeat={repeat}
                  repeatingSource={repeatingSource}
                />
              }
              foodSearch={foodSearch}
              disabled={disabled}
              emptyFoodsText="Create a food before logging this meal."
              emptySearchText="No foods found."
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
                  : `${formatNumber({
                      maximumFractionDigits: 0,
                      value: nutrients.energyKcal,
                    })} kcal`;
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
            />
            <BottomActionBar style={styles.entryActions}>
              <Button
                disabled={disabled}
                icon={PenLine}
                onPress={() => {
                  router.push({
                    pathname: "/days/[dateKey]/meals/[meal]/one-off",
                    params: { dateKey, meal },
                  });
                }}
                style={styles.entryAction}
                variant="secondary"
              >
                One-off entry
              </Button>
              <Button
                disabled={disabled}
                icon={Plus}
                onPress={() => {
                  router.replace({
                    pathname: "/foods/new",
                    params: { dateKey, meal },
                  });
                }}
                style={styles.entryAction}
                variant="secondary"
              >
                New food
              </Button>
            </BottomActionBar>
          </View>
        ) : (
          <QuantityEntry
            quantityAccuracy={quantityAccuracy}
            changeAccuracy={(accuracy) =>
              send(AddMealFoodEvents.ChangeAccuracy({ accuracy }))
            }
            changeQuantity={(value) => {
              send(AddMealFoodEvents.ChangeQuantity({ quantityAmount: value }));
            }}
            disabled={disabled}
            mealLabel={mealLabel}
            portionId={portionId}
            quantityAmount={quantityAmount}
            quantityUnit={quantityUnit}
            selectMeasurementUnit={(unit) => {
              send(AddMealFoodEvents.SelectMeasurementUnit({ unit }));
            }}
            selectPortion={(selectedPortionId) => {
              send(
                AddMealFoodEvents.SelectPortion({
                  portionId: selectedPortionId,
                })
              );
            }}
            selectedFood={selectedFood}
            selectedFoodNutrients={selectedFoodNutrients}
            selectedFoodQuantityLabel={selectedFoodQuantityLabel}
            submit={() => {
              send(AddMealFoodEvents.Submit());
            }}
            submitDisabled={submitDisabled}
          />
        )}
      </AppScreen>
    </KeyboardAvoidingView>
  );
}

function AddFoodListHeader({
  addedFoodIds,
  confirmation,
  dateKey,
  disabled,
  foodSearch,
  foodUsage,
  foods,
  meal,
  mealLabel,
  onQuickAdd,
  onRepeat,
  quickAddingFoodId,
  repeat,
  repeatingSource,
}: {
  readonly addedFoodIds: readonly Domain.FoodId[];
  readonly confirmation: string | null;
  readonly dateKey: Domain.DateKey;
  readonly disabled: boolean;
  readonly foodSearch: Parameters<typeof FoodSearchField>[0]["foodSearch"];
  readonly foodUsage: AddMealFoodData["foodUsage"];
  readonly foods: readonly Domain.Food[];
  readonly meal: Domain.MealId;
  readonly mealLabel: string;
  readonly onQuickAdd: (food: Domain.Food) => void;
  readonly onRepeat: (source: RepeatMealSource) => void;
  readonly quickAddingFoodId: Domain.FoodId | null;
  readonly repeat: MealRepeats.MealRepeatSuggestion | null;
  readonly repeatingSource: RepeatMealSource | null;
}) {
  const [search, sendSearch] = useChildMachine(foodSearch);
  const searching = Option.match(search, {
    onNone: () => false,
    onSome: (current) => current.value.query.trim() !== "",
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
  const previous = repeat?.previous ?? null;
  const usual =
    repeat?.usual === null ||
    repeat?.usual === undefined ||
    repeat.usual.sameAsPrevious
      ? null
      : repeat.usual;

  return (
    <View style={styles.listHeader}>
      {confirmation === null ? null : (
        <Notice message={confirmation} tone="success" />
      )}
      {previous === null && usual === null ? null : (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Repeat</Text>
          {previous === null ? null : (
            <View style={styles.cardRow}>
              <View style={styles.cardRowCopy}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {previousMealTitle({
                    mealLabel,
                    previous,
                    targetDateKey: dateKey,
                  })}
                </Text>
                <Text numberOfLines={1} style={styles.rowDetail}>
                  {itemCountLabel({ count: previous.entries.length })} ·{" "}
                  {mealEntriesEnergyLabel({
                    foods,
                    mealEntries: previous.entries,
                  })}
                </Text>
              </View>
              <PillButton
                accessibilityLabel={`Add all from ${previousMealTitle({ mealLabel, previous, targetDateKey: dateKey })}`}
                disabled={disabled}
                label="Add all"
                loading={repeatingSource === "previous"}
                onPress={() => {
                  onRepeat("previous");
                }}
                variant="primary"
              />
            </View>
          )}
          {usual === null ? null : (
            <View style={styles.cardRow}>
              <View style={styles.cardRowCopy}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {usualMealTitle({ mealLabel })}
                </Text>
                <Text numberOfLines={1} style={styles.rowDetail}>
                  {usualMealFrequency({ usual })} ·{" "}
                  {itemCountLabel({ count: usual.entries.length })} ·{" "}
                  {mealEntriesEnergyLabel({
                    foods,
                    mealEntries: usual.entries,
                  })}
                </Text>
              </View>
              <PillButton
                accessibilityLabel={`Add all from ${usualMealTitle({ mealLabel })}`}
                disabled={disabled}
                label="Add all"
                loading={repeatingSource === "usual"}
                onPress={() => {
                  onRepeat("usual");
                }}
                variant={previous === null ? "primary" : "secondary"}
              />
            </View>
          )}
        </View>
      )}
      <FoodSearchField foodSearch={foodSearch} disabled={disabled} />
      {searching || !Array.isReadonlyArrayNonEmpty(recentFoods) ? null : (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Recent in {mealLabel}</Text>
          {recentFoods.map(({ food, usage }) => {
            const added = addedFoodIds.includes(food.id);
            const nutrients = FoodMeasurements.nutrientsFromLoggedQuantity({
              food,
              quantity: usage.latestQuantity,
            });
            const amountLabel = `${usage.latestQuantityAccuracy === "estimated" ? "≈ " : ""}${formatLoggedFoodQuantity({ quantity: usage.latestQuantity })}`;

            return (
              <View key={food.id} style={styles.cardRow}>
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
                    styles.cardRowCopy,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {food.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.rowDetail}>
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
      <Text style={styles.listLabel}>
        {searching ? "Results" : "All foods"}
      </Text>
    </View>
  );
}

function QuantityEntry({
  quantityAccuracy,
  changeAccuracy,
  changeQuantity,
  disabled,
  mealLabel,
  portionId,
  quantityAmount,
  quantityUnit,
  selectMeasurementUnit,
  selectPortion,
  selectedFood,
  selectedFoodNutrients,
  selectedFoodQuantityLabel,
  submit,
  submitDisabled,
}: {
  readonly quantityAccuracy: Domain.QuantityAccuracy;
  readonly changeAccuracy: (accuracy: Domain.QuantityAccuracy) => void;
  readonly changeQuantity: (quantityAmount: string) => void;
  readonly disabled: boolean;
  readonly mealLabel: string;
  readonly portionId: Domain.FoodPortionId | null;
  readonly quantityAmount: string;
  readonly quantityUnit: Domain.MeasurementUnit;
  readonly selectMeasurementUnit: (unit: Domain.MeasurementUnit) => void;
  readonly selectPortion: (portionId: Domain.FoodPortionId) => void;
  readonly selectedFood: Domain.Food;
  readonly selectedFoodNutrients: ReturnType<
    typeof FoodMeasurements.nutrientsFromLoggedQuantity
  >;
  readonly selectedFoodQuantityLabel: string | undefined;
  readonly submit: () => void;
  readonly submitDisabled: boolean;
}) {
  const selectedPortion =
    portionId === null
      ? undefined
      : selectedFood.portions.find((portion) => portion.id === portionId);
  const selectedMeasureLabel =
    selectedPortion?.name ?? (quantityUnit === "l" ? "L" : quantityUnit);
  const measurementUnits = FoodMeasurements.availableMeasurementUnits({
    food: selectedFood,
  });
  const measureOptions = [
    ...measurementUnits.map((unit) => ({
      _tag: "MeasurementUnit" as const,
      label: unit === "l" ? "L" : unit,
      unit,
      value: `unit:${unit}`,
    })),
    ...selectedFood.portions.map((portion) => ({
      _tag: "Portion" as const,
      label: portion.name,
      portionId: portion.id,
      value: `portion:${portion.id}`,
    })),
  ];
  const selectedMeasureValue =
    selectedPortion === undefined
      ? `unit:${quantityUnit}`
      : `portion:${selectedPortion.id}`;

  return (
    <View style={styles.quantityLayout}>
      <ScrollView
        style={styles.quantityScroll}
        contentContainerStyle={styles.quantityBody}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <NumberField
          accessibilityLabel={`${mealLabel} quantity in ${selectedMeasureLabel}`}
          autoFocus
          editable={!disabled}
          label="Amount"
          onChangeText={(value) => {
            changeQuantity(value);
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
                  selectMeasurementUnit(selectedOption.unit);
                } else if (selectedOption?._tag === "Portion") {
                  selectPortion(selectedOption.portionId);
                }
              }}
              options={measureOptions}
              selectedValue={selectedMeasureValue}
              title="Measure amount as"
            />
          }
          selectTextOnFocus
          value={quantityAmount}
        />
        <FoodNutrientOverview
          brand={selectedFood.brand}
          name={selectedFood.name}
          nutrients={selectedFoodNutrients}
          secondaryLabel={selectedFoodQuantityLabel}
        />
        <QuantityAccuracySelect
          accuracy={quantityAccuracy}
          disabled={disabled}
          change={changeAccuracy}
        />
      </ScrollView>
      <BottomActionBar>
        <Button
          accessibilityLabel={`Add food to ${mealLabel}`}
          disabled={submitDisabled}
          icon={Check}
          loading={disabled}
          onPress={() => {
            submit();
          }}
          style={styles.footerButton}
        >
          Add
        </Button>
      </BottomActionBar>
    </View>
  );
}

function _replacePath(path: Parameters<typeof router.replace>[0]) {
  router.replace(path);
}

const recentFoodLimit = 8;

const styles = StyleSheet.create({
  listHeader: {
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  card: {
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  cardLabel: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    letterSpacing: 0.7,
    lineHeight: tokens.type.lineHeight.xs,
    paddingBottom: spacing.sm,
    textTransform: "uppercase",
  },
  cardRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderTopColor: color.hairline,
    borderTopWidth: 1,
    paddingVertical: spacing.sm,
  },
  cardRowCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  rowTitle: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  rowDetail: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  listLabel: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    letterSpacing: 0.7,
    lineHeight: tokens.type.lineHeight.xs,
    paddingTop: spacing.sm,
    textTransform: "uppercase",
  },
  pressed: {
    opacity: 0.82,
  },
  entryActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  entryAction: {
    flex: 1,
  },
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: 0,
  },
  searchHeader: {
    marginBottom: 0,
  },
  searchBody: {
    flex: 1,
    marginHorizontal: -spacing.lg,
  },
  notice: {
    marginBottom: spacing.md,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    backgroundColor: color.bg,
  },
  quantityLayout: {
    flex: 1,
    marginHorizontal: -spacing.lg,
  },
  quantityScroll: {
    flex: 1,
  },
  quantityBody: {
    gap: spacing.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
  },
  footerButton: {
    flex: 1,
  },
});
