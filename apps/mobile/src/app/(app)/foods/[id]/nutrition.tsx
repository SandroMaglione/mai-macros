import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/field";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  FoodNutritionEvents,
  FoodNutritionLoaderEvents,
  FoodNutritionLoaderMachine,
  FoodNutritionMachine,
  FoodNutritionStates,
  nutrientFields,
  nutritionCorrections,
  nutritionDraft,
  type FoodNutritionData,
} from "@/machines/food-nutrition-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { RotateCcw, Save } from "lucide-react-native";
import { Alert, Keyboard, StyleSheet, Text, View } from "react-native";

export default function FoodNutritionRoute() {
  const params = useSchemaLocalSearchParams(
    Schema.Struct({ id: Domain.FoodId })
  );
  return Option.isNone(params) ? (
    <Redirect href="/foods" />
  ) : (
    <FoodNutritionLoader foodId={params.value.id} />
  );
}

function FoodNutritionLoader({ foodId }: { readonly foodId: Domain.FoodId }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodNutritionLoaderMachine, { foodId })
  );
  const state = snapshot.state;

  return state.path === "Ready" ? (
    <FoodNutritionEditor data={state.value.data} />
  ) : (
    <Page back={_back} title="Nutrition">
      {state.path === "Loading" ? (
        <LoadingView message="Loading food" />
      ) : (
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(FoodNutritionLoaderEvents.Retry());
          }}
          title="Food unavailable"
        />
      )}
    </Page>
  );
}

function FoodNutritionEditor({ data }: { readonly data: FoodNutritionData }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodNutritionMachine, data)
  );
  const { food, draft, usage, message } = snapshot.value;
  const busy = FoodNutritionStates.matches(snapshot, "Saving");
  const savedDraft = nutritionDraft(food.nutritionCorrections);
  const hasChanges = nutrientFields.some(
    ({ key }) => draft[key] !== savedDraft[key]
  );
  const hasCorrections = nutrientFields.some(
    ({ key }) => food.nutritionCorrections[key] !== undefined
  );
  const valid = Option.isSome(nutritionCorrections(draft));

  if (food.origin !== "app-default") {
    return (
      <Page back={_back} subtitle={food.name} title="Nutrition">
        <Notice
          message="Change this food's nutrition from its details."
          tone="neutral"
        />
      </Page>
    );
  }

  return (
    <Page
      back={_back}
      footer={
        <Button
          style={styles.save}
          icon={Save}
          loading={busy}
          disabled={busy || !valid || !hasChanges}
          onPress={() => {
            Keyboard.dismiss();
            send(FoodNutritionEvents.Save());
          }}
        >
          Save nutrition
        </Button>
      }
      subtitle={`${food.name} · per ${food.nutritionReference.amount} ${food.nutritionReference.unit === "l" ? "L" : food.nutritionReference.unit}`}
      title="Nutrition"
    >
      <View style={styles.heading}>
        <Text style={styles.lead}>
          {usage.mealEntryCount === 0
            ? "Applies to future entries."
            : `Applies to ${usage.mealEntryCount} past ${usage.mealEntryCount === 1 ? "entry" : "entries"} and future entries.`}
        </Text>
        <Text style={styles.muted}>
          Blank fields use catalog values. Enter 0 for zero.
        </Text>
      </View>
      <View style={styles.grid}>
        {nutrientFields.map(({ key, label, unit }) => (
          <NumberField
            key={key}
            style={styles.field}
            accessibilityLabel={label}
            label={label}
            editable={!busy}
            value={draft[key]}
            placeholder={food[key]?.toString() ?? "Unknown"}
            onChangeText={(value) => {
              send(FoodNutritionEvents.Change({ field: key, value }));
            }}
            rightElement={<Text style={styles.muted}>{unit}</Text>}
            selectTextOnFocus
          />
        ))}
      </View>
      {!valid ? (
        <Notice
          message="Enter a number of zero or more, or leave the field blank."
          tone="danger"
        />
      ) : null}
      {message === null ? null : (
        <Notice message={message} tone={hasChanges ? "danger" : "neutral"} />
      )}
      {hasCorrections ? (
        <View style={styles.reset}>
          <TextAction
            disabled={busy}
            icon={RotateCcw}
            label="Reset to catalog"
            onPress={() => {
              Keyboard.dismiss();
              Alert.alert(
                "Reset to catalog?",
                "Restore the original nutrition for all past and future entries using this food.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Reset",
                    style: "destructive",
                    onPress: () => {
                      send(FoodNutritionEvents.Reset());
                    },
                  },
                ]
              );
            }}
            tone="danger"
          />
        </View>
      ) : null}
    </Page>
  );
}

const _back = {
  label: "Food",
  onPress: () => {
    router.back();
  },
};

const styles = StyleSheet.create({
  heading: { gap: spacing.xs },
  lead: {
    ...textStyle.body,
  },
  muted: {
    ...textStyle.small,
    color: color.textMuted,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.lg,
  },
  field: { minWidth: spacing.huge * 3.5, flexBasis: 0, flexGrow: 1 },
  reset: { alignItems: "flex-start" },
  save: { flex: 1 },
});
