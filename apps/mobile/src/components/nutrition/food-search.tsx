import { formatNumber } from "@/lib/format";
import {
  color,
  control,
  layout,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import { useChildMachine, useMachine } from "@/hooks/use-machine";
import {
  FoodSearchOrderDialogEvents,
  FoodSearchOrderDialogMachine,
  FoodSearchOrderDialogStates,
} from "@/machines/food-search-order-dialog-machine";
import { useAtomSet } from "@effect/atom-react";
import { FoodSearchMachine } from "@mai/machines";
import { Utils, type Domain } from "@mai/nutrition";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option } from "effect";
import { Check, ChevronDown, Search } from "lucide-react-native";
import {
  ActionSheetIOS,
  Modal,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { ReactElement, ReactNode } from "react";

import { FoodCurrentPriceIndicator } from "./food-current-price-indicator";

const dominantMacronutrientIndicator = {
  carbs: {
    accessibilityLabel: "mostly carbs",
    color: color.nutritionCarbs,
  },
  fat: {
    accessibilityLabel: "mostly fat",
    color: color.nutritionFat,
  },
  protein: {
    accessibilityLabel: "mostly protein",
    color: color.nutritionProtein,
  },
} satisfies Record<
  Utils.DominantMacronutrient,
  {
    readonly accessibilityLabel: string;
    readonly color: string;
  }
>;

export type FoodSearchAtom = AtomMachine.ChildMachineAtom<
  typeof FoodSearchMachine.FoodSearchChild
>;

type FoodSearchMacroOrderOption = {
  readonly accessibilityLabel: string;
  readonly color: string;
  readonly key: string;
  readonly label: string;
  readonly macroOrder: FoodSearchMachine.FoodSearchMacroOrder | null;
};

const foodSearchDefaultMacroOrderOption = {
  accessibilityLabel: "Use default food order",
  color: color.textSubtle,
  key: "default",
  label: "Default",
  macroOrder: null,
} satisfies FoodSearchMacroOrderOption;

const foodSearchMacroOrderOptions = [
  foodSearchDefaultMacroOrderOption,
  {
    accessibilityLabel: "Order foods by price coverage and usage",
    color: color.warningText,
    key: "price-coverage",
    label: "Price coverage",
    macroOrder: "priceCoverage",
  },
  {
    accessibilityLabel: "Order foods by calories",
    color: color.nutritionEnergy,
    key: "energy",
    label: "Calories",
    macroOrder: "energy",
  },
  {
    accessibilityLabel: "Order foods by highest calories per gram",
    color: color.nutritionEnergy,
    key: "calorie-density-high",
    label: "Highest kcal/g",
    macroOrder: "calorieDensityHigh",
  },
  {
    accessibilityLabel: "Order foods by lowest calories per gram",
    color: color.textMuted,
    key: "calorie-density-low",
    label: "Lowest kcal/g",
    macroOrder: "calorieDensityLow",
  },
  {
    accessibilityLabel: "Order foods by least expensive current price",
    color: color.textMuted,
    key: "price-low",
    label: "Least expensive",
    macroOrder: "priceLow",
  },
  {
    accessibilityLabel: "Order foods by most expensive current price",
    color: color.safeText,
    key: "price-high",
    label: "Most expensive",
    macroOrder: "priceHigh",
  },
  {
    accessibilityLabel: "Order foods by fat",
    color: color.nutritionFat,
    key: "fat",
    label: "Fat",
    macroOrder: "fat",
  },
  {
    accessibilityLabel: "Order foods by saturated fat",
    color: color.nutritionFat,
    key: "saturated-fat",
    label: "Saturated fat",
    macroOrder: "saturatedFat",
  },
  {
    accessibilityLabel: "Order foods by carbs",
    color: color.nutritionCarbs,
    key: "carbs",
    label: "Carbs",
    macroOrder: "carbs",
  },
  {
    accessibilityLabel: "Order foods by sugar",
    color: color.nutritionSugar,
    key: "sugar",
    label: "Sugar",
    macroOrder: "sugar",
  },
  {
    accessibilityLabel: "Order foods by fiber",
    color: color.nutritionFiber,
    key: "fiber",
    label: "Fiber",
    macroOrder: "fiber",
  },
  {
    accessibilityLabel: "Order foods by protein",
    color: color.nutritionProtein,
    key: "protein",
    label: "Protein",
    macroOrder: "protein",
  },
  {
    accessibilityLabel: "Order foods by salt",
    color: color.nutritionSalt,
    key: "salt",
    label: "Salt",
    macroOrder: "salt",
  },
] satisfies readonly FoodSearchMacroOrderOption[];

export function FoodSearch({
  foodSearch,
  disabled = false,
  emptyFoodsText = "No foods available.",
  emptySearchText = "No foods found.",
  getPrimaryLabel,
  getSecondaryLabel,
  placeholder = "Search food or brand",
}: {
  readonly foodSearch: FoodSearchAtom;
  readonly disabled?: boolean;
  readonly emptyFoodsText?: string;
  readonly emptySearchText?: string;
  readonly getPrimaryLabel?: (food: Domain.Food) => string | undefined;
  readonly getSecondaryLabel?: (food: Domain.Food) => string | undefined;
  readonly placeholder?: string;
}) {
  return (
    <View style={styles.root}>
      <FoodSearchField
        foodSearch={foodSearch}
        disabled={disabled}
        placeholder={placeholder}
      />
      <FoodSearchResults
        foodSearch={foodSearch}
        disabled={disabled}
        emptyFoodsText={emptyFoodsText}
        emptySearchText={emptySearchText}
        getPrimaryLabel={getPrimaryLabel}
        getSecondaryLabel={getSecondaryLabel}
      />
    </View>
  );
}

export function FoodSearchField({
  foodSearch,
  autoFocus = false,
  disabled,
  placeholder = "Search food or brand",
}: {
  readonly foodSearch: FoodSearchAtom;
  readonly autoFocus?: boolean;
  readonly disabled: boolean;
  readonly placeholder?: string;
}) {
  const [dialogSnapshot, sendDialog] = useMachine(() =>
    AtomMachine.make(FoodSearchOrderDialogMachine)
  );
  const [search, send] = useChildMachine(foodSearch);

  if (Option.isNone(search)) {
    return null;
  }

  const { macroOrder, query } = search.value.value;
  const selectedOrderOption =
    foodSearchMacroOrderOptions.find(
      (option) => option.macroOrder === macroOrder
    ) ?? foodSearchDefaultMacroOrderOption;

  return (
    <View style={styles.searchShell}>
      <Search color={color.textSubtle} size={20} strokeWidth={3} />
      <TextInput
        accessibilityLabel="Food search"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        editable={!disabled}
        inputMode="search"
        onChangeText={(value) => {
          send(
            FoodSearchMachine.FoodSearchEvents.ChangeQuery({ query: value })
          );
        }}
        onSubmitEditing={() => {
          send(FoodSearchMachine.FoodSearchEvents.SelectFirstMatchingFood());
        }}
        placeholder={placeholder}
        placeholderTextColor={color.textSubtle}
        returnKeyType="search"
        selectionColor={color.primary}
        style={styles.searchInput}
        value={query}
      />
      <FoodSearchMacroOrderSelector
        disabled={disabled}
        selectedOption={selectedOrderOption}
        onPress={() => {
          if (Platform.OS === "ios") {
            ActionSheetIOS.showActionSheetWithOptions(
              {
                cancelButtonIndex: foodSearchMacroOrderOptions.length,
                options: [
                  ...foodSearchMacroOrderOptions.map((option) => option.label),
                  "Cancel",
                ],
                title: "Order foods",
                userInterfaceStyle: "dark",
              },
              (buttonIndex) => {
                const option = foodSearchMacroOrderOptions[buttonIndex];

                if (option === undefined) {
                  return;
                }

                send(
                  FoodSearchMachine.FoodSearchEvents.ChangeMacroOrder({
                    macroOrder: option.macroOrder,
                  })
                );
              }
            );
            return;
          }

          sendDialog(FoodSearchOrderDialogEvents.Open());
        }}
      />
      <FoodSearchMacroOrderDialog
        foodSearch={foodSearch}
        selectedOption={selectedOrderOption}
        visible={FoodSearchOrderDialogStates.matches(dialogSnapshot, "Open")}
        onClose={() => {
          sendDialog(FoodSearchOrderDialogEvents.Close());
        }}
      />
    </View>
  );
}

function FoodSearchMacroOrderSelector({
  disabled,
  onPress,
  selectedOption,
}: {
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly selectedOption: FoodSearchMacroOrderOption;
}) {
  return (
    <Pressable
      accessibilityLabel={selectedOption.accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      hitSlop={spacing.sm}
      onPress={onPress}
      style={({ pressed }) => [
        styles.orderSelector,
        pressed && !disabled ? styles.orderSelectorPressed : null,
        disabled ? styles.orderSelectorDisabled : null,
      ]}
    >
      <View
        accessible={false}
        style={[
          styles.orderSelectorDot,
          { backgroundColor: selectedOption.color },
        ]}
      />
      <ChevronDown color={color.textSubtle} size={14} strokeWidth={3} />
    </Pressable>
  );
}

function FoodSearchMacroOrderDialog({
  foodSearch,
  onClose,
  selectedOption,
  visible,
}: {
  readonly foodSearch: FoodSearchAtom;
  readonly onClose: () => void;
  readonly selectedOption: FoodSearchMacroOrderOption;
  readonly visible: boolean;
}) {
  const send = useAtomSet(foodSearch.send);

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={styles.orderDialogBackdrop}
      >
        <View style={styles.orderDialog} onStartShouldSetResponder={() => true}>
          <Text style={styles.orderDialogTitle}>Order foods</Text>
          <ScrollView
            contentContainerStyle={styles.orderDialogOptions}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {foodSearchMacroOrderOptions.map((option) => (
              <Pressable
                accessibilityLabel={option.accessibilityLabel}
                accessibilityRole="button"
                key={option.key}
                onPress={() => {
                  send(
                    FoodSearchMachine.FoodSearchEvents.ChangeMacroOrder({
                      macroOrder: option.macroOrder,
                    })
                  );
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.orderDialogOption,
                  selectedOption.key === option.key
                    ? styles.orderDialogOptionSelected
                    : null,
                  pressed ? styles.orderDialogOptionPressed : null,
                ]}
              >
                <View
                  accessible={false}
                  style={[
                    styles.orderDialogOptionDot,
                    { backgroundColor: option.color },
                  ]}
                />
                <Text style={styles.orderDialogOptionLabel}>
                  {option.label}
                </Text>
                {selectedOption.key === option.key ? (
                  <Check color={color.text} size={18} strokeWidth={3} />
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  );
}

export function FoodSearchResults({
  foodSearch,
  disabled,
  emptyFoodsText,
  emptySearchText,
  getPrimaryLabel,
  getSecondaryLabel,
  header,
  leadingFoodIds = [],
  renderTrailing,
}: {
  readonly header?: ReactElement;
  readonly leadingFoodIds?: readonly Domain.FoodId[];
  readonly renderTrailing?: (food: Domain.Food) => ReactNode;
  readonly foodSearch: FoodSearchAtom;
  readonly disabled: boolean;
  readonly emptyFoodsText: string;
  readonly emptySearchText: string;
  readonly getPrimaryLabel?: (food: Domain.Food) => string | undefined;
  readonly getSecondaryLabel?: (food: Domain.Food) => string | undefined;
}) {
  const [search, send] = useChildMachine(foodSearch);

  if (Option.isNone(search)) {
    return null;
  }

  const { foods, matchingFoods, query, selectedFoodId } = search.value.value;
  const emptyText =
    !Array.isReadonlyArrayNonEmpty(foods) || query.trim() === ""
      ? emptyFoodsText
      : emptySearchText;
  const listedFoods =
    query.trim() === "" && Array.isReadonlyArrayNonEmpty(leadingFoodIds)
      ? [
          ...leadingFoodIds.flatMap((foodId) =>
            matchingFoods.filter((food) => food.id === foodId)
          ),
          ...matchingFoods.filter((food) => !leadingFoodIds.includes(food.id)),
        ]
      : matchingFoods;

  return (
    <FlatList
      data={listedFoods}
      ItemSeparatorComponent={FoodSearchSeparator}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(food) => food.id}
      ListHeaderComponent={header}
      ListEmptyComponent={<FoodSearchEmpty text={emptyText} />}
      renderItem={({ item }) => (
        <FoodSearchResult
          disabled={disabled}
          food={item}
          nameGroupLabel={FoodSearchMachine.getFoodNameGroupLabel({
            food: item,
            foods,
          })}
          primaryLabel={getPrimaryLabel?.(item)}
          secondaryLabel={getSecondaryLabel?.(item)}
          selected={selectedFoodId === item.id}
          trailing={renderTrailing?.(item)}
          onPress={() => {
            send(
              FoodSearchMachine.FoodSearchEvents.SelectFood({ foodId: item.id })
            );
          }}
        />
      )}
      style={styles.list}
      contentContainerStyle={
        !Array.isReadonlyArrayNonEmpty(matchingFoods)
          ? styles.emptyContent
          : styles.listContent
      }
    />
  );
}

function FoodSearchResult({
  disabled,
  food,
  nameGroupLabel,
  onPress,
  primaryLabel,
  secondaryLabel,
  selected,
  trailing,
}: {
  readonly disabled: boolean;
  readonly food: Domain.Food;
  readonly trailing?: ReactNode;
  readonly nameGroupLabel: FoodSearchMachine.FoodNameGroupLabel | null;
  readonly onPress: () => void;
  readonly primaryLabel?: string;
  readonly secondaryLabel?: string;
  readonly selected: boolean;
}) {
  const brandLabel =
    food.brand === undefined || food.brand.trim() === "" ? null : food.brand;
  const perReferenceLabel = `${formatNumber({
    maximumFractionDigits: 0,
    value: Utils.foodNutrition(food).energyKcal,
  })} kcal / ${formatNumber({
    maximumFractionDigits: 2,
    value: food.nutritionReference.amount,
  })} ${food.nutritionReference.unit === "l" ? "L" : food.nutritionReference.unit}`;
  const dominantMacronutrientMetas = Utils.findDominantMacronutrients({
    food,
  }).map((macronutrient) => dominantMacronutrientIndicator[macronutrient]);
  const dominantMacronutrientLabel = !Array.isReadonlyArrayNonEmpty(
    dominantMacronutrientMetas
  )
    ? undefined
    : dominantMacronutrientMetas
        .map((meta) => meta.accessibilityLabel)
        .join(", ");
  const isDefaultFood = food.origin === "app-default";
  const defaultFoodAccessibilityLabel = isDefaultFood
    ? ", pre-installed food"
    : "";
  const accessibilityLabel = [
    `${food.name}${defaultFoodAccessibilityLabel}`,
    brandLabel,
    nameGroupLabel,
    dominantMacronutrientLabel,
    primaryLabel ?? perReferenceLabel,
    secondaryLabel,
  ]
    .filter(
      (label): label is string =>
        label !== null && label !== undefined && label !== ""
    )
    .join(", ");

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.result,
        selected ? styles.resultSelected : null,
        pressed && !disabled ? styles.resultPressed : null,
        disabled ? styles.resultDisabled : null,
      ]}
    >
      <View style={styles.resultCopy}>
        <View style={styles.titleRow}>
          <Text numberOfLines={2} style={styles.resultTitle}>
            {food.name}
          </Text>
          {nameGroupLabel === null ? null : (
            <View
              style={[
                styles.nameGroupBadge,
                nameGroupLabel === "Newest"
                  ? styles.nameGroupBadgeNewest
                  : styles.nameGroupBadgeOlder,
              ]}
            >
              <Text
                style={[
                  styles.nameGroupBadgeText,
                  nameGroupLabel === "Newest"
                    ? styles.nameGroupBadgeTextNewest
                    : styles.nameGroupBadgeTextOlder,
                ]}
              >
                {nameGroupLabel}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.summaryRow}>
          <FoodCurrentPriceIndicator food={food} />
          {!Array.isReadonlyArrayNonEmpty(dominantMacronutrientMetas) ? null : (
            <View accessible={false} style={styles.macronutrientDots}>
              {dominantMacronutrientMetas.map((meta) => (
                <View
                  key={meta.accessibilityLabel}
                  style={[
                    styles.macronutrientDot,
                    { backgroundColor: meta.color },
                  ]}
                />
              ))}
            </View>
          )}
          <Text numberOfLines={1} style={styles.resultSummary}>
            {brandLabel ?? perReferenceLabel}
          </Text>
        </View>
      </View>
      {primaryLabel === undefined && secondaryLabel === undefined ? null : (
        <View style={styles.resultMetrics}>
          <Text numberOfLines={1} style={styles.primaryMetric}>
            {primaryLabel ?? ""}
          </Text>
          <Text
            accessible={secondaryLabel !== undefined}
            numberOfLines={1}
            style={styles.secondaryMetric}
          >
            {secondaryLabel}
          </Text>
        </View>
      )}
      {trailing}
    </Pressable>
  );
}

function FoodSearchEmpty({ text }: { readonly text: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

function FoodSearchSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    gap: spacing.lg,
  },
  searchShell: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: control.borderWidth,
    borderColor: color.controlBorder,
    borderRadius: control.radius,
    paddingHorizontal: spacing.lg,
    backgroundColor: color.surface,
  },
  searchInput: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  orderSelector: {
    minWidth: layout.minTapTarget,
    height: layout.minTapTarget,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderRadius: radius.sm,
  },
  orderSelectorPressed: {
    backgroundColor: color.surfaceRaised,
  },
  orderSelectorDisabled: {
    opacity: 0.5,
  },
  orderSelectorDot: {
    width: spacing.sm + spacing.xxs,
    height: spacing.sm + spacing.xxs,
    borderRadius: radius.pill,
  },
  orderDialogBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: color.overlay,
  },
  orderDialog: {
    maxHeight: "80%",
    gap: spacing.sm,
    borderRadius: radius.card,
    padding: spacing.lg,
    backgroundColor: color.sheet,
  },
  orderDialogOptions: {
    gap: spacing.sm,
  },
  orderDialogTitle: {
    ...textStyle.title2,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  orderDialogOption: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
  },
  orderDialogOptionSelected: {
    backgroundColor: color.accentSoft,
  },
  orderDialogOptionPressed: {
    opacity: 0.86,
  },
  orderDialogOptionDot: {
    width: spacing.sm + spacing.xxs,
    height: spacing.sm + spacing.xxs,
    flexShrink: 0,
    borderRadius: radius.pill,
  },
  orderDialogOptionLabel: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: spacing.xl,
  },
  emptyContent: {
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  emptyText: {
    ...textStyle.small,
    textAlign: "center",
  },
  result: {
    minHeight: layout.itemRowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.gutter,
    paddingVertical: spacing.md,
  },
  resultSelected: {
    backgroundColor: color.accentSoft,
  },
  resultPressed: {
    opacity: 0.72,
  },
  resultDisabled: {
    opacity: 0.58,
  },
  separator: {
    height: StyleSheet.hairlineWidth * 2,
    marginHorizontal: spacing.gutter,
    backgroundColor: color.rule,
  },
  resultCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  titleRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  resultTitle: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flexShrink: 1,
  },
  nameGroupBadge: {
    flexShrink: 0,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  nameGroupBadgeNewest: {
    backgroundColor: color.okSoft,
  },
  nameGroupBadgeOlder: {
    backgroundColor: color.surface,
  },
  nameGroupBadgeText: {
    ...textStyle.micro,
  },
  nameGroupBadgeTextNewest: {
    color: color.ok,
  },
  nameGroupBadgeTextOlder: {
    color: color.textMuted,
  },
  resultSummary: {
    ...textStyle.small,
    minWidth: 0,
    flexShrink: 1,
  },
  summaryRow: {
    minHeight: textStyle.small.lineHeight,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  macronutrientDot: {
    width: spacing.xs + spacing.xxs,
    height: spacing.xs + spacing.xxs,
    flexShrink: 0,
    borderRadius: radius.pill,
  },
  macronutrientDots: {
    flexShrink: 0,
    flexDirection: "row",
    gap: spacing.xxs,
  },
  resultMetrics: {
    maxWidth: "40%",
    flexShrink: 0,
    alignItems: "flex-end",
    gap: spacing.xxs,
  },
  primaryMetric: {
    ...textStyle.number,
    textAlign: "right",
  },
  secondaryMetric: {
    ...textStyle.caption,
    textAlign: "right",
  },
});
