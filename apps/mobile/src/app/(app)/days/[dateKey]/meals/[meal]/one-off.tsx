import {
  FoodQuickInputTextField,
  FoodQuickInputFeedback,
} from "@/components/nutrition/food-quick-input";
import { OneOffEntryList } from "@/components/nutrition/one-off-entry-list";
import { Button } from "@/components/ui/button";
import { DisclosureCard } from "@/components/ui/disclosure-card";
import { Field, NumberField, TextArea } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { InputSelect } from "@/components/ui/input-select";
import { LoadingView } from "@/components/ui/loading-view";
import { Page } from "@/components/ui/page";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TextAction } from "@/components/ui/text-action";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { useMachine } from "@/hooks/use-machine";
import { dayBackLabel } from "@/lib/date-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  OneOffEntryEvents,
  OneOffEntryMachine,
  OneOffEntryStates,
  type OneOffRoute,
} from "@/machines/one-off-entry-machine";
import { nutrientLabels } from "@/lib/nutrient-quality";
import { color, spacing, textStyle } from "@/theme/tokens";
import { nutrientFieldColors } from "@/theme/nutrient-field-colors";
import { Domain, Reporting } from "@mai/nutrition";
import { Array, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Trash2 } from "lucide-react-native";
import { Alert, StyleSheet, Text, View } from "react-native";

const RouteParams = Schema.Struct({
  dateKey: Domain.DateKey,
  meal: Domain.MealId,
  mealEntryId: Schema.optional(Domain.MealEntryId),
});
export default function OneOffScreen() {
  const params = useSchemaLocalSearchParams(RouteParams);
  if (Option.isNone(params)) return <Redirect href="/" />;
  return (
    <OneOffForm
      route={{ ...params.value, mealEntryId: params.value.mealEntryId ?? null }}
    />
  );
}
function OneOffForm({ route }: { readonly route: OneOffRoute }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(OneOffEntryMachine, route)
  );
  const {
    values,
    notice,
    quickInput,
    quickInputIssues,
    historyQuery,
    history,
    matchingHistory,
  } = snapshot.value;
  const isHistory = OneOffEntryStates.matches(snapshot, "History");
  const disabled = !OneOffEntryStates.matches(snapshot, "Ready");
  const showingForm =
    !OneOffEntryStates.matches(snapshot, "Loading") &&
    !OneOffEntryStates.matches(snapshot, "Failure") &&
    !isHistory;

  return (
    <Page
      back={{
        label: dayBackLabel({ dateKey: route.dateKey }),
        onPress: () => {
          router.replace({
            pathname: "/days/[dateKey]",
            params: { dateKey: route.dateKey },
          });
        },
      }}
      contentStyle={isHistory ? styles.historyContent : undefined}
      flush={isHistory}
      footer={
        showingForm ? (
          <>
            <Button
              disabled={
                disabled ||
                values.name.trim() === "" ||
                Array.isReadonlyArrayNonEmpty(quickInputIssues)
              }
              loading={OneOffEntryStates.matches(snapshot, "Saving")}
              onPress={() => send(OneOffEntryEvents.Save())}
            >
              {route.mealEntryId === null ? "Add to meal" : "Save entry"}
            </Button>
            {route.mealEntryId === null ? null : (
              <Button
                disabled={disabled}
                icon={Trash2}
                onPress={() =>
                  Alert.alert(
                    "Delete entry?",
                    "Remove this one-off entry from the diary?",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () => send(OneOffEntryEvents.Delete()),
                      },
                    ]
                  )
                }
                variant="danger"
              >
                Delete entry
              </Button>
            )}
          </>
        ) : undefined
      }
      scroll={!isHistory}
      title={route.mealEntryId === null ? "One-off" : "Edit one-off"}
    >
      {route.mealEntryId === null &&
      (OneOffEntryStates.matches(snapshot, "Ready") || isHistory) ? (
        <View style={isHistory ? styles.gutter : undefined}>
          <SegmentedControl
            onSelect={(value) =>
              value === "past"
                ? send(OneOffEntryEvents.ShowHistory())
                : send(OneOffEntryEvents.ShowForm())
            }
            options={[
              { label: "New", value: "new" },
              { label: "Past entries", value: "past" },
            ]}
            selected={isHistory ? "past" : "new"}
            tone="neutral"
          />
        </View>
      ) : null}
      {OneOffEntryStates.matches(snapshot, "Loading") ? (
        <LoadingView message="Opening meal" />
      ) : null}
      {OneOffEntryStates.matches(snapshot, "Failure") ? (
        <RetryNotice
          message={notice ?? "Could not open this meal."}
          onRetry={() => send(OneOffEntryEvents.Retry())}
          title="Meal unavailable"
        />
      ) : isHistory ? (
        <>
          <View style={styles.gutter}>
            <Field
              accessibilityLabel="Search past one-off entries"
              placeholder="Name or amount"
              value={historyQuery}
              onChangeText={(query) =>
                send(OneOffEntryEvents.SearchHistory({ query }))
              }
            />
          </View>
          {OneOffEntryStates.matches(snapshot, "History.Loading") ? (
            <LoadingView message="Loading past entries" />
          ) : null}
          {OneOffEntryStates.matches(snapshot, "History.Failure") ||
          (OneOffEntryStates.matches(snapshot, "History.Ready") &&
            history === null) ? (
            <View style={styles.gutter}>
              <RetryNotice
                message={notice ?? "Unable to load past entries"}
                onRetry={() => send(OneOffEntryEvents.Retry())}
                title="Past entries unavailable"
              />
            </View>
          ) : OneOffEntryStates.matches(snapshot, "History.Ready") ? (
            <OneOffEntryList
              send={send}
              entries={matchingHistory}
              empty={
                <Text style={styles.empty}>
                  {historyQuery.trim() === ""
                    ? "No past one-off entries yet"
                    : "No matching entries"}
                </Text>
              }
            />
          ) : null}
        </>
      ) : (
        <>
          <FoodQuickInputTextField
            disabled={disabled}
            input={quickInput}
            onChangeText={(input) =>
              send(OneOffEntryEvents.ChangeQuickInput({ input }))
            }
            placeholder="Noodle bowl, 1 bowl, k650 p25 c80 f20"
          />
          <FoodQuickInputFeedback issues={quickInputIssues} />
          <Group title="What you ate">
            <View style={styles.stack}>
              <Field
                label="Name"
                accessibilityLabel="One-off name"
                value={values.name}
                editable={!disabled}
                onChangeText={(value) =>
                  send(OneOffEntryEvents.Text({ field: "name", value }))
                }
                placeholder="Restaurant noodle bowl"
              />
              <Field
                label="Amount eaten"
                accessibilityLabel="Amount eaten"
                value={values.amountDescription}
                editable={!disabled}
                onChangeText={(value) =>
                  send(
                    OneOffEntryEvents.Text({
                      field: "amountDescription",
                      value,
                    })
                  )
                }
                placeholder="1 bowl, half a plate…"
              />
            </View>
          </Group>
          <Group title="Nutrition">
            <View style={styles.sourceActions}>
              <Text style={styles.sourceLabel}>Mark all</Text>
              <TextAction
                disabled={disabled}
                label="Estimated"
                onPress={() =>
                  send(OneOffEntryEvents.AllSources({ source: "Estimated" }))
                }
              />
              <TextAction
                disabled={disabled}
                label="Recorded"
                onPress={() =>
                  send(OneOffEntryEvents.AllSources({ source: "Recorded" }))
                }
              />
            </View>
            <View style={styles.nutrientGrid}>
              {Reporting.NutrientNames.slice(0, 4).map((field) => (
                <OneOffNutrientInput
                  disabled={disabled}
                  field={field}
                  key={field}
                  onChangeSource={(source) =>
                    send(OneOffEntryEvents.Source({ field, source }))
                  }
                  onChangeValue={(value) =>
                    send(OneOffEntryEvents.Nutrient({ field, value }))
                  }
                  source={values.nutrients[field].source}
                  value={values.nutrients[field].value}
                />
              ))}
            </View>
            <DisclosureCard title="More nutrients">
              <View style={styles.nutrientGrid}>
                {Reporting.NutrientNames.slice(4).map((field) => (
                  <OneOffNutrientInput
                    disabled={disabled}
                    field={field}
                    key={field}
                    onChangeSource={(source) =>
                      send(OneOffEntryEvents.Source({ field, source }))
                    }
                    onChangeValue={(value) =>
                      send(OneOffEntryEvents.Nutrient({ field, value }))
                    }
                    source={values.nutrients[field].source}
                    value={values.nutrients[field].value}
                  />
                ))}
              </View>
            </DisclosureCard>
          </Group>
          <DisclosureCard
            detail={values.note.trim() === "" ? undefined : values.note.trim()}
            title="Note"
          >
            <TextArea
              accessibilityLabel="One-off note"
              value={values.note}
              editable={!disabled}
              onChangeText={(value) =>
                send(OneOffEntryEvents.Text({ field: "note", value }))
              }
            />
          </DisclosureCard>
          {route.mealEntryId === null ? null : (
            <Field
              accessibilityLabel="Time eaten"
              editable={!disabled}
              helperText="Leave it empty when you don't know."
              keyboardType="numbers-and-punctuation"
              label="Time eaten"
              onChangeText={(time) =>
                send(OneOffEntryEvents.ChangeTime({ time }))
              }
              placeholder="13:30"
              value={snapshot.value.timeInput}
            />
          )}
          {notice === null ? null : <Notice message={notice} tone="danger" />}
        </>
      )}
    </Page>
  );
}

function OneOffNutrientInput({
  disabled,
  field,
  onChangeSource,
  onChangeValue,
  source,
  value,
}: {
  readonly disabled: boolean;
  readonly field: Reporting.NutrientName;
  readonly onChangeSource: (source: "Estimated" | "Recorded") => void;
  readonly onChangeValue: (value: string) => void;
  readonly source: string;
  readonly value: string;
}) {
  return (
    <NumberField
      label={nutrientLabels[field]}
      labelStyle={{ color: nutrientFieldColors[field] }}
      accessibilityLabel={`One-off ${nutrientLabels[field]}`}
      value={value}
      placeholder="—"
      editable={!disabled}
      onChangeText={onChangeValue}
      rightElement={
        <InputSelect
          title={`${nutrientLabels[field]} source`}
          disabled={disabled}
          selectedValue={source}
          options={[
            { label: "Estimated", value: "Estimated" },
            { label: "Recorded", value: "Recorded" },
          ]}
          onSelect={(selected) => {
            if (selected === "Estimated" || selected === "Recorded")
              onChangeSource(selected);
          }}
        />
      }
      style={styles.nutrientField}
    />
  );
}

const styles = StyleSheet.create({
  empty: { ...textStyle.small, color: color.textMuted },
  footerButton: { flex: 1 },
  gutter: { paddingHorizontal: spacing.gutter },
  historyContent: { gap: spacing.lg },
  nutrientField: { minWidth: spacing.huge * 3.5, flexBasis: 0, flexGrow: 1 },
  nutrientGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.lg,
  },
  sourceActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  sourceLabel: { ...textStyle.small, marginRight: spacing.xs },
  stack: { gap: spacing.lg },
  start: { alignItems: "flex-start" },
});
