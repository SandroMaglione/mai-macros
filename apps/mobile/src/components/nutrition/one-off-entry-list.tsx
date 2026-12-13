import { formatShortDate } from "@/lib/format";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { formatNutrientValue } from "@/lib/nutrient-quality";
import { OneOffEntryEvents } from "@/machines/one-off-entry-machine";
import type { Domain } from "@mai/nutrition";
import { memo, type ReactElement } from "react";
import { FlatList, Pressable, StyleSheet, Text } from "react-native";

type SendReuse = (event: ReturnType<typeof OneOffEntryEvents.Reuse>) => void;

export function OneOffEntryList({
  send,
  entries,
  empty,
}: {
  readonly send: SendReuse;
  readonly entries: readonly Domain.OneOffMealEntry[];
  readonly empty: ReactElement;
}) {
  return (
    <FlatList
      data={entries}
      keyExtractor={(entry) => entry.id}
      renderItem={({ item }) => <OneOffEntryRow send={send} entry={item} />}
      ListEmptyComponent={empty}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={7}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={styles.list}
      contentContainerStyle={styles.listContent}
    />
  );
}

const OneOffEntryRow = memo(function OneOffEntryRow({
  send,
  entry,
}: {
  readonly send: SendReuse;
  readonly entry: Domain.OneOffMealEntry;
}) {
  const date = formatShortDate({ dateKey: entry.dateKey });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reuse ${entry.name}, ${entry.amountDescription}, ${date}`}
      style={({ pressed }) => [styles.entry, pressed ? styles.pressed : null]}
      onPress={() => send(OneOffEntryEvents.Reuse({ mealEntryId: entry.id }))}
    >
      <Text style={styles.name} numberOfLines={2} ellipsizeMode="tail">
        {entry.name}
      </Text>
      <Text style={styles.caption}>
        {entry.amountDescription === "" ? "" : `${entry.amountDescription} · `}
        {date}
      </Text>
      <Text style={styles.values}>
        {[
          {
            nutrient: entry.nutrients.energyKcal,
            suffix: " kcal",
            prefix: "",
            color: color.text,
          },
          {
            nutrient: entry.nutrients.proteinGrams,
            suffix: "",
            prefix: "P ",
            color: color.nutritionProtein,
          },
          {
            nutrient: entry.nutrients.carbsGrams,
            suffix: "",
            prefix: "C ",
            color: color.nutritionCarbs,
          },
          {
            nutrient: entry.nutrients.fatGrams,
            suffix: "",
            prefix: "F ",
            color: color.nutritionFat,
          },
        ]
          .filter(({ nutrient }) => nutrient._tag !== "Unknown")
          .map(({ nutrient, prefix, suffix, color: nutrientColor }, index) => (
            <Text key={prefix}>
              {index === 0 ? "" : " · "}
              <Text style={{ color: nutrientColor }}>
                {`${prefix}${formatNutrientValue(nutrient)}${suffix}`}
              </Text>
            </Text>
          ))}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  list: { flex: 1 },
  listContent: { paddingHorizontal: spacing.gutter, paddingBottom: spacing.lg },
  entry: {
    minHeight: layout.itemRowHeight,
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: color.rule,
  },
  pressed: { opacity: 0.7 },
  name: { ...textStyle.bodyStrong },
  caption: { ...textStyle.caption },
  values: { ...textStyle.small, color: color.text },
});
