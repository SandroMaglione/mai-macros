import { FoodForm } from "@/components/nutrition/food-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { describeFoodChanges } from "@/lib/food-change-summary";
import {
  formatCurrencyMinor,
  formatNumber,
  formatShortDate,
} from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  FoodEditorEvents,
  FoodEditorMachine,
  foodEditorLoadFailedMessage,
} from "@/machines/food-editor-machine";
import { color, radius, spacing, textStyle } from "@/theme/tokens";
import { FoodFormMachine } from "@mai/machines";
import { Domain, Utils, type Foods } from "@mai/nutrition";
import { Array, Option, Schema } from "effect";
import { Redirect, router, useFocusEffect } from "expo-router";
import {
  CircleCheck,
  Copy,
  Pencil,
  ReceiptEuro,
  Ruler,
  Save,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from "lucide-react-native";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useCallback, type ReactNode } from "react";

const FoodEditorRouteParams = Schema.Struct({
  id: Domain.FoodId,
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function FoodEditorRoute() {
  const params = useSchemaLocalSearchParams(FoodEditorRouteParams);

  return Option.isNone(params) ? (
    <Redirect href="/" />
  ) : (
    <FoodEditorScreen dateKey={params.value.dateKey} foodId={params.value.id} />
  );
}

function FoodEditorScreen({
  dateKey,
  foodId,
}: {
  readonly dateKey: Domain.DateKey | undefined;
  readonly foodId: Domain.FoodId;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    MachineAtoms.make(FoodEditorMachine, { foodId })
  );
  useFocusEffect(
    useCallback(() => {
      send(FoodEditorEvents.Refresh());
    }, [send])
  );
  const { message } = snapshot.value;
  const editorState = snapshot.state.state;
  const foodForm = machine.child(FoodFormMachine.FoodFormChild);

  if (editorState.path === "Editor.Deleted")
    return (
      <Redirect
        href={{
          pathname: "/foods",
          params: dateKey === undefined ? {} : { dateKey },
        }}
      />
    );
  if (
    editorState.path === "Editor.Loading" ||
    (editorState.path === "Editor.Loaded" &&
      editorState.state.path === "Editor.Loaded.Deleting")
  ) {
    return (
      <Page back={_foodsBack} title="Food">
        <LoadingView
          message={
            editorState.path === "Editor.Loaded"
              ? "Deleting food"
              : "Loading food"
          }
        />
      </Page>
    );
  }

  if (editorState.path === "Editor.LoadFailed") {
    return (
      <Page back={_foodsBack} title="Food">
        <RetryNotice
          message={message ?? foodEditorLoadFailedMessage}
          onRetry={() => {
            send(FoodEditorEvents.Retry());
          }}
          title="Food unavailable"
        />
      </Page>
    );
  }

  if (editorState.path === "Editor.Completed") {
    return (
      <WorkflowPage food={editorState.value.food} title="Food saved">
        <Notice message={message ?? "Food saved."} tone="success" />
        <Button
          icon={Save}
          onPress={() => {
            router.replace({
              pathname: "/foods",
              params: dateKey === undefined ? {} : { dateKey },
            });
          }}
        >
          Back to foods
        </Button>
      </WorkflowPage>
    );
  }

  const { food, foods, usage } = editorState.value;
  const step = editorState.state;

  if (step.path === "Editor.Loaded.CopyForm") {
    return (
      <FoodForm
        action="edit"
        backLabel={food.name}
        disabled={false}
        feedback={message === null ? undefined : { message, tone: "danger" }}
        foodForm={foodForm}
        hasFailed={false}
        heading="Copy food"
        intro={
          <Notice
            message="This creates a separate food. The source food and previous meal entries will not change."
            tone="neutral"
          />
        }
        onBack={() => {
          send(FoodEditorEvents.BackToChoice());
        }}
        portionUsage={[]}
        showMassVolumeConversion={false}
        showPortions={false}
        submitLabel="Review copy"
      />
    );
  }

  if (
    step.path === "Editor.Loaded.EditFormWarning" ||
    step.path === "Editor.Loaded.EditForm" ||
    step.path === "Editor.Loaded.PreviewingEdit" ||
    step.path === "Editor.Loaded.ReviewingEdit" ||
    step.path === "Editor.Loaded.Editing"
  ) {
    const previewing = step.path === "Editor.Loaded.PreviewingEdit";
    const editing = step.path === "Editor.Loaded.Editing";
    const draft =
      step.path === "Editor.Loaded.EditFormWarning" ? null : step.value.draft;
    const changes = draft === null ? [] : describeFoodChanges({ draft, food });

    return (
      <>
        <FoodForm
          action="edit"
          backLabel={food.name}
          disabled={previewing || editing}
          feedback={message === null ? undefined : { message, tone: "danger" }}
          foodForm={foodForm}
          hasFailed={false}
          heading="Edit food details"
          onBack={() => {
            send(FoodEditorEvents.BackToChoice());
          }}
          portionUsage={usage.portions}
          showMassVolumeConversion={false}
          showPortions={false}
          submitLabel={
            editing
              ? "Saving changes"
              : previewing
                ? "Reviewing changes"
                : "Review changes"
          }
        />
        <EditImpactDialog
          onCancel={() => {
            send(FoodEditorEvents.BackToChoice());
          }}
          onContinue={() => {
            send(FoodEditorEvents.AcknowledgeEdit());
          }}
          usage={usage}
          visible={step.path === "Editor.Loaded.EditFormWarning"}
        />
        <EditReviewDialog
          changes={changes}
          loading={editing}
          onCancel={() => {
            send(FoodEditorEvents.BackToForm());
          }}
          onConfirm={() => {
            send(FoodEditorEvents.ConfirmEdit());
          }}
          usage={usage}
          visible={step.path === "Editor.Loaded.ReviewingEdit" || editing}
        />
      </>
    );
  }

  if (step.path === "Editor.Loaded.ChoosingAction") {
    const catalogFood = food.origin === "app-default";
    const nutrition = Utils.foodNutrition(food);
    const currentPrice = food.prices.find((price) => price.isCurrent);
    const conversion = food.massVolumeConversion;
    const reference = `${formatNumber({ maximumFractionDigits: 2, value: food.nutritionReference.amount })} ${food.nutritionReference.unit === "l" ? "L" : food.nutritionReference.unit}`;
    const rows = [
      catalogFood
        ? {
            detail: "Correct values for every entry",
            icon: SlidersHorizontal,
            onPress: () => router.push(`/foods/${food.id}/nutrition`),
            title: "Nutrition",
            tone: "accent" as const,
          }
        : {
            detail: "Name, brand and nutrients",
            icon: Pencil,
            onPress: () => {
              send(FoodEditorEvents.ChooseEdit());
            },
            title: "Details",
            tone: "accent" as const,
          },
      {
        detail: catalogFood
          ? "Copy this food to change its portions"
          : Array.isReadonlyArrayNonEmpty(food.portions)
            ? food.portions.map((portion) => portion.name).join(", ")
            : "None yet",
        icon: Ruler,
        onPress: catalogFood
          ? undefined
          : () => router.push(`/foods/${food.id}/portions`),
        title: "Portions",
        tone: "cool" as const,
      },
      {
        detail:
          currentPrice === undefined
            ? "No price"
            : `${formatCurrencyMinor({ currency: currentPrice.currency, minorValue: currentPrice.priceMinor })} per ${formatNumber({ maximumFractionDigits: 2, value: currentPrice.referenceQuantity.amount })} ${currentPrice.referenceQuantity.unit === "l" ? "L" : currentPrice.referenceQuantity.unit}`,
        icon: ReceiptEuro,
        onPress: () => router.push(`/foods/${food.id}/prices`),
        title: "Prices",
        tone: "warm" as const,
      },
      {
        detail:
          conversion === undefined
            ? "Not set"
            : `${formatNumber({ maximumFractionDigits: 2, value: conversion.mass.amount })} ${conversion.mass.unit} = ${formatNumber({ maximumFractionDigits: 2, value: conversion.volume.amount })} ${conversion.volume.unit === "l" ? "L" : conversion.volume.unit}`,
        icon: Scale,
        onPress: () => router.push(`/foods/${food.id}/conversion`),
        title: "Weight and volume",
        tone: "ok" as const,
      },
      {
        detail: "A separate food; past entries stay",
        icon: Copy,
        onPress: () => {
          send(FoodEditorEvents.ChooseCopy());
        },
        title: "Copy food",
        tone: "violet" as const,
      },
    ];

    return (
      <WorkflowPage food={food} title={food.name}>
        <View style={styles.summary}>
          <Text
            accessibilityLabel={`${formatNumber({ maximumFractionDigits: 0, value: nutrition.energyKcal })} kilocalories per ${reference}`}
            maxFontSizeMultiplier={1.4}
            style={styles.hero}
          >
            {formatNumber({
              maximumFractionDigits: 0,
              value: nutrition.energyKcal,
            })}
            <Text style={styles.heroUnit}>{` kcal per ${reference}`}</Text>
          </Text>
          <View style={styles.macros}>
            {(
              [
                {
                  label: "Protein",
                  value: nutrition.proteinGrams,
                  tint: color.protein,
                },
                {
                  label: "Carbs",
                  value: nutrition.carbsGrams,
                  tint: color.carbs,
                },
                { label: "Fat", value: nutrition.fatGrams, tint: color.fat },
              ] as const
            ).map((macro) => (
              <View key={macro.label} style={styles.macro}>
                <View
                  style={[styles.macroMark, { backgroundColor: macro.tint }]}
                />
                <Text style={styles.macroLabel}>{macro.label}</Text>
                <Text style={styles.macroValue}>
                  {`${formatNumber({ maximumFractionDigits: 1, value: macro.value })} g`}
                </Text>
              </View>
            ))}
          </View>
          <Text style={styles.usage}>
            {usage.mealEntryCount === 0
              ? "Not used in any entry yet"
              : `Used in ${usage.mealEntryCount} ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}`}
          </Text>
        </View>
        <View>
          {rows.map((row, index) => (
            <ListRow
              accessibilityLabel={`${row.title}, ${row.detail}`}
              detail={row.detail}
              divider={index > 0}
              key={row.title}
              leading={<IconTile icon={row.icon} tone={row.tone} />}
              onPress={row.onPress}
              title={row.title}
            />
          ))}
        </View>
        {message === null ? null : <Notice message={message} tone="danger" />}
        {food.origin === "user" && usage.mealEntryCount === 0 ? (
          <View style={styles.deleteRow}>
            <TextAction
              accessibilityLabel={`Delete ${food.name}`}
              icon={Trash2}
              label="Delete food"
              onPress={() => {
                Alert.alert(
                  `Delete ${food.name}?`,
                  "It is not used in any entry. This removes it from your foods.",
                  [
                    { style: "cancel", text: "Keep" },
                    {
                      onPress: () => {
                        send(FoodEditorEvents.DeleteFood());
                      },
                      style: "destructive",
                      text: "Delete",
                    },
                  ]
                );
              }}
              tone="danger"
            />
          </View>
        ) : null}
      </WorkflowPage>
    );
  }

  if (
    step.path === "Editor.Loaded.ReviewingCopy" ||
    step.path === "Editor.Loaded.Copying"
  ) {
    const { draft } = step.value;
    const duplicateCount = foods.filter(
      (candidate) =>
        _normalizeNameGroupValue(candidate.name) ===
          _normalizeNameGroupValue(draft.name) &&
        _normalizeNameGroupValue(candidate.brand ?? "") ===
          _normalizeNameGroupValue(draft.brand ?? "")
    ).length;
    return (
      <WorkflowPage food={food} title="Review food copy">
        <Notice
          message="A new food and new portion definitions will be created. The source food and every previous entry stay unchanged."
          tone="neutral"
        />
        {duplicateCount === 0 ? null : (
          <Notice
            message={`${duplicateCount} existing ${duplicateCount === 1 ? "food has" : "foods have"} the same name and brand. Search will mark this copy as Newest and the previous matches as Older.`}
            tone="warning"
          />
        )}
        {message === null ? null : <Notice message={message} tone="danger" />}
        <BottomActions
          back={() => {
            send(FoodEditorEvents.BackToForm());
          }}
          confirm={() => {
            send(FoodEditorEvents.Apply());
          }}
          confirmLabel="Create food copy"
          loading={step.path === "Editor.Loaded.Copying"}
        />
      </WorkflowPage>
    );
  }

  return null;
}

function WorkflowPage({
  children,
  food,
  title,
}: {
  readonly children: ReactNode;
  readonly food: Domain.Food;
  readonly title: string;
}) {
  return (
    <Page
      back={_foodsBack}
      subtitle={
        title === food.name
          ? food.brand
          : [food.name, food.brand]
              .filter((part) => part !== undefined)
              .join(" · ")
      }
      title={title}
    >
      {children}
    </Page>
  );
}

function BottomActions({
  back,
  confirm,
  confirmLabel,
  loading = false,
}: {
  readonly back: () => void;
  readonly confirm: () => void;
  readonly confirmLabel: string;
  readonly loading?: boolean;
}) {
  return (
    <View style={styles.inlineActions}>
      <Button
        disabled={loading}
        onPress={back}
        style={styles.action}
        variant="secondary"
      >
        Back
      </Button>
      <Button loading={loading} onPress={confirm} style={styles.action}>
        {confirmLabel}
      </Button>
    </View>
  );
}

function EditImpactDialog({
  onCancel,
  onContinue,
  usage,
  visible,
}: {
  readonly onCancel: () => void;
  readonly onContinue: () => void;
  readonly usage: Foods.FoodEditUsage;
  readonly visible: boolean;
}) {
  const changesHistory = usage.mealEntryCount > 0;

  return (
    <Dialog
      actions={
        <>
          <Button onPress={onCancel} style={styles.action} variant="secondary">
            Cancel
          </Button>
          <Button onPress={onContinue} style={styles.action}>
            Continue
          </Button>
        </>
      }
      icon={
        changesHistory
          ? { icon: ShieldAlert, tone: "warm" }
          : { icon: CircleCheck, tone: "ok" }
      }
      onDismiss={onCancel}
      title={
        usage.mealEntryCount === 0
          ? "Edit this unused food?"
          : "Edit this food everywhere?"
      }
      visible={visible}
    >
      <ScrollView style={styles.dialogScroll}>
        <Text style={styles.dialogMessage}>
          {usage.mealEntryCount === 0
            ? "It has never been used, so no previous day changes."
            : `It appears in ${usage.mealEntryCount} meal ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}. Saving recalculates those days. Portions are managed separately.`}
        </Text>
      </ScrollView>
    </Dialog>
  );
}

function EditReviewDialog({
  changes,
  loading,
  onCancel,
  onConfirm,
  usage,
  visible,
}: {
  readonly changes: readonly string[];
  readonly loading: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly usage: Foods.FoodEditUsage;
  readonly visible: boolean;
}) {
  const changesHistory = usage.mealEntryCount > 0;

  return (
    <Dialog
      actions={
        <>
          <Button
            disabled={loading}
            onPress={onCancel}
            style={styles.action}
            variant="secondary"
          >
            Back
          </Button>
          <Button
            disabled={!Array.isReadonlyArrayNonEmpty(changes)}
            loading={loading}
            onPress={onConfirm}
            style={styles.action}
            variant={changesHistory ? "danger" : "primary"}
          >
            Save changes
          </Button>
        </>
      }
      icon={
        changesHistory
          ? { icon: ShieldAlert, tone: "warm" }
          : { icon: CircleCheck, tone: "ok" }
      }
      onDismiss={loading ? null : onCancel}
      subtitle={
        usage.mealEntryCount === 0
          ? "No previous entry changes."
          : `Recalculates ${usage.mealEntryCount} previous ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}. This cannot be undone.`
      }
      title="Review changes"
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.changeList}
        style={styles.dialogScroll}
      >
        {Array.isReadonlyArrayNonEmpty(changes) ? (
          changes.map((change) => (
            <Text key={change} style={styles.changeItem}>
              {change}
            </Text>
          ))
        ) : (
          <Text style={styles.dialogMessage}>No field values changed.</Text>
        )}
      </ScrollView>
    </Dialog>
  );
}

function _usageDateRange(usage: Foods.FoodEditUsage) {
  if (usage.firstDateKey === undefined || usage.lastDateKey === undefined) {
    return "";
  }

  const firstDate = formatShortDate({ dateKey: usage.firstDateKey });
  return usage.firstDateKey === usage.lastDateKey
    ? ` on ${firstDate}`
    : ` between ${firstDate} and ${formatShortDate({ dateKey: usage.lastDateKey })}`;
}

function _normalizeNameGroupValue(value: string) {
  return value.trim().normalize("NFKC").toLocaleLowerCase();
}

const _foodsBack = {
  label: "Foods",
  onPress: () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/foods");
  },
};

const styles = StyleSheet.create({
  summary: {
    gap: spacing.lg,
  },
  hero: {
    ...textStyle.hero,
  },
  heroUnit: {
    ...textStyle.heading,
    color: color.textMuted,
  },
  macros: {
    flexDirection: "row",
    gap: spacing.lg,
  },
  macro: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  macroMark: {
    height: spacing.xs + spacing.xxs,
    borderRadius: radius.xs,
  },
  macroLabel: {
    ...textStyle.caption,
  },
  macroValue: {
    ...textStyle.number,
  },
  usage: {
    ...textStyle.small,
  },
  deleteRow: {
    alignItems: "flex-start",
  },
  inlineActions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  action: {
    minWidth: 0,
    flex: 1,
  },
  dialogScroll: {
    flexShrink: 1,
  },
  dialogMessage: {
    ...textStyle.body,
    color: color.textMuted,
  },
  changeList: {
    gap: spacing.sm,
  },
  changeItem: {
    ...textStyle.body,
  },
});
