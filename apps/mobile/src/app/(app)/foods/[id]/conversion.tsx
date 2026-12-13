import { MeasurementUnitSelect } from "@/components/nutrition/measurement-unit-select";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { NumberField } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { formatNumber, formatShortDate } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  conversionFromForm,
  FoodConversionEvents,
  FoodConversionLoaderEvents,
  FoodConversionLoaderMachine,
  FoodConversionMachine,
  FoodConversionStates,
  type ConversionForm,
  type ConversionValue,
  type FoodConversionData,
} from "@/machines/food-conversion-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import { Domain, Foods, Measurements } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Save, ShieldAlert, Trash2 } from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";

const RouteParams = Schema.Struct({ id: Domain.FoodId });

export default function FoodConversionRoute() {
  const params = useSchemaLocalSearchParams(RouteParams);
  return Option.isNone(params) ? (
    <Redirect href="/" />
  ) : (
    <FoodConversionLoader foodId={params.value.id} />
  );
}

function FoodConversionLoader({ foodId }: { readonly foodId: Domain.FoodId }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodConversionLoaderMachine, { foodId })
  );
  const state = snapshot.state;

  if (state.path === "Loading") {
    return (
      <Page back={_back} title="Weight and volume">
        <LoadingView message="Loading conversion" />
      </Page>
    );
  }

  if (state.path === "Failed") {
    return (
      <Page back={_back} title="Weight and volume">
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(FoodConversionLoaderEvents.Retry());
          }}
          title="Food unavailable"
        />
      </Page>
    );
  }

  return <FoodConversionScreen data={state.value.data} />;
}

function FoodConversionScreen({ data }: { readonly data: FoodConversionData }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodConversionMachine, data)
  );
  const { food, form, message, messageTone, usage } = snapshot.value;
  const busy =
    FoodConversionStates.matches(snapshot, "Previewing") ||
    FoodConversionStates.matches(snapshot, "Saving");
  const massBlank = form.massAmount.trim() === "";
  const volumeBlank = form.volumeAmount.trim() === "";
  const massAmount = Number(form.massAmount.replace(",", "."));
  const volumeAmount = Number(form.volumeAmount.replace(",", "."));
  const formIsValid =
    massBlank || volumeBlank
      ? massBlank && volumeBlank
      : Number.isFinite(massAmount) &&
        massAmount > 0 &&
        Number.isFinite(volumeAmount) &&
        volumeAmount > 0;
  const currentConversion = food.massVolumeConversion;
  const nextConversion = conversionFromForm(form);
  const hasChanges =
    currentConversion === undefined || nextConversion === undefined
      ? currentConversion !== nextConversion
      : currentConversion.mass.amount !== nextConversion.mass.amount ||
        currentConversion.mass.unit !== nextConversion.mass.unit ||
        currentConversion.volume.amount !== nextConversion.volume.amount ||
        currentConversion.volume.unit !== nextConversion.volume.unit;
  const conversionLabel = _conversionLabel(food.massVolumeConversion);

  return (
    <>
      <Page
        back={_back}
        footer={
          <Button
            disabled={busy || !formIsValid || !hasChanges}
            icon={Save}
            loading={busy}
            onPress={() => {
              send(FoodConversionEvents.Submit());
            }}
            style={styles.action}
          >
            Save conversion
          </Button>
        }
        subtitle={[food.name, food.brand]
          .filter((part) => part !== undefined)
          .join(" · ")}
        title="Weight and volume"
      >
        <View style={styles.lead}>
          <Text maxFontSizeMultiplier={1.4} style={styles.current}>
            {conversionLabel ?? "Not set"}
          </Text>
          <Text style={styles.helpText}>
            One weight-to-volume match for this food. Used when a quantity and a
            price are measured differently.
          </Text>
        </View>
        {usage.mealEntryCount === 0 ? null : (
          <Notice
            message={`Changing it can recalculate ${usage.mealEntryCount} previous meal ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}.`}
            tone="warning"
          />
        )}
        {message === null ? null : (
          <Notice message={message} tone={messageTone} />
        )}
        <Group title={conversionLabel === null ? "Set it" : "Change it"}>
          <View style={styles.stack}>
            <NumberField
              editable={!busy}
              label="Weight"
              onChangeText={(value) => {
                send(FoodConversionEvents.ChangeMassAmount({ value }));
              }}
              placeholder="1.03"
              rightElement={
                <MeasurementUnitSelect
                  disabled={busy}
                  onSelect={(unit) => {
                    if (Measurements.isMassUnit(unit)) {
                      send(FoodConversionEvents.ChangeMassUnit({ unit }));
                    }
                  }}
                  selectedUnit={form.massUnit}
                  title="Mass unit"
                  units={["g", "kg", "oz", "lb"]}
                />
              }
              value={form.massAmount}
            />
            <NumberField
              editable={!busy}
              label="Equals this volume"
              onChangeText={(value) => {
                send(FoodConversionEvents.ChangeVolumeAmount({ value }));
              }}
              placeholder="1"
              rightElement={
                <MeasurementUnitSelect
                  disabled={busy}
                  onSelect={(unit) => {
                    if (Measurements.isVolumeUnit(unit)) {
                      send(FoodConversionEvents.ChangeVolumeUnit({ unit }));
                    }
                  }}
                  selectedUnit={form.volumeUnit}
                  title="Volume unit"
                  units={["ml", "l"]}
                />
              }
              value={form.volumeAmount}
            />
            <Text style={styles.helpText}>
              For a density of 1.03 kg/L, enter 1.03 kg = 1 L.
            </Text>
          </View>
        </Group>
        {food.massVolumeConversion === undefined ? null : (
          <View style={styles.remove}>
            <TextAction
              disabled={busy}
              icon={Trash2}
              label="Remove conversion"
              onPress={() => {
                send(FoodConversionEvents.Remove());
              }}
              tone="danger"
            />
          </View>
        )}
      </Page>
      <ReviewDialog
        food={food}
        form={form}
        loading={FoodConversionStates.matches(snapshot, "Saving")}
        onCancel={() => {
          send(FoodConversionEvents.CancelReview());
        }}
        onConfirm={() => {
          send(FoodConversionEvents.Confirm());
        }}
        usage={usage}
        visible={
          FoodConversionStates.matches(snapshot, "Reviewing") ||
          FoodConversionStates.matches(snapshot, "Saving")
        }
      />
    </>
  );
}

function ReviewDialog({
  food,
  form,
  loading,
  onCancel,
  onConfirm,
  usage,
  visible,
}: {
  readonly food: Domain.Food;
  readonly form: ConversionForm;
  readonly loading: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly usage: Foods.FoodEditUsage;
  readonly visible: boolean;
}) {
  const previousLabel = _conversionLabel(food.massVolumeConversion);
  const nextLabel = _conversionLabel(conversionFromForm(form));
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
            loading={loading}
            onPress={onConfirm}
            style={styles.action}
            variant="danger"
          >
            Confirm change
          </Button>
        </>
      }
      icon={{ icon: ShieldAlert, tone: "warm" }}
      onDismiss={loading ? null : onCancel}
      subtitle={`Recalculates ${usage.mealEntryCount} previous meal ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}. This cannot be undone.`}
      title="Review conversion change"
      visible={visible}
    >
      <ScrollView style={styles.dialogScroll}>
        <Text style={styles.dialogChange}>
          {previousLabel ?? "No conversion"} → {nextLabel ?? "No conversion"}
        </Text>
      </ScrollView>
    </Dialog>
  );
}

function _conversionLabel(conversion: ConversionValue | undefined) {
  return conversion === undefined
    ? null
    : `${formatNumber({ maximumFractionDigits: 3, value: conversion.mass.amount })} ${conversion.mass.unit} = ${formatNumber({ maximumFractionDigits: 3, value: conversion.volume.amount })} ${conversion.volume.unit === "l" ? "L" : conversion.volume.unit}`;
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

const _back = {
  label: "Food",
  onPress: () => {
    router.back();
  },
};

const styles = StyleSheet.create({
  action: { minWidth: 0, flex: 1 },
  current: {
    ...textStyle.hero,
    color: color.ok,
  },
  dialogChange: {
    ...textStyle.heading,
  },
  dialogScroll: { flexShrink: 1 },
  helpText: {
    ...textStyle.small,
  },
  lead: { gap: spacing.sm },
  remove: { alignItems: "flex-start" },
  stack: { gap: spacing.lg },
});
