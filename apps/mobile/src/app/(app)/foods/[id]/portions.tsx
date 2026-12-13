import { MeasurementUnitSelect } from "@/components/nutrition/measurement-unit-select";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberField } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { formatNumber, formatShortDate } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  FoodPortionsEvents,
  FoodPortionsLoaderEvents,
  FoodPortionsLoaderMachine,
  FoodPortionsMachine,
  FoodPortionsStates,
  type FoodPortionsData,
  type PortionFormField,
  type PortionFormValues,
} from "@/machines/food-portions-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import { Domain, Foods } from "@mai/nutrition";
import { Array, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import {
  CopyPlus,
  Plus,
  Ruler,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react-native";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

const RouteParams = Schema.Struct({ id: Domain.FoodId });

export default function FoodPortionsRoute() {
  const params = useSchemaLocalSearchParams(RouteParams);
  return Option.isNone(params) ? (
    <Redirect href="/" />
  ) : (
    <FoodPortionsLoader foodId={params.value.id} />
  );
}

function FoodPortionsLoader({ foodId }: { readonly foodId: Domain.FoodId }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodPortionsLoaderMachine, { foodId })
  );
  const state = snapshot.state;

  if (state.path === "Loading") {
    return <PortionsLoading />;
  }
  if (state.path === "Failed") {
    return (
      <PortionsLoadFailure
        message={state.value.message}
        onRetry={() => {
          send(FoodPortionsLoaderEvents.Retry());
        }}
      />
    );
  }

  return <FoodPortionsScreen data={state.value.data} />;
}

function PortionsLoading() {
  return (
    <Page back={_back} title="Portions">
      <LoadingView message="Loading portions" />
    </Page>
  );
}

function PortionsLoadFailure({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <Page back={_back} title="Portions">
      <RetryNotice
        message={message}
        onRetry={onRetry}
        title="Portions unavailable"
      />
    </Page>
  );
}

function FoodPortionsScreen({ data }: { readonly data: FoodPortionsData }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodPortionsMachine, data)
  );
  const state = snapshot.state;

  if (state.path === "Reloading") {
    return <PortionsLoading />;
  }
  if (state.path === "ReloadFailed") {
    return (
      <PortionsLoadFailure
        message={state.value.message}
        onRetry={() => {
          send(FoodPortionsEvents.Retry());
        }}
      />
    );
  }

  const { food, form, message, messageTone, usage } = state.value;
  const selectedPortionId =
    state.state.path === "Loaded.Listing" ? null : state.state.value.portionId;
  const selectedPortion =
    selectedPortionId === null
      ? undefined
      : food.portions.find((portion) => portion.id === selectedPortionId);
  const selectedUsage =
    selectedPortion === undefined
      ? undefined
      : usage.portions.find(
          (candidate) => candidate.portionId === selectedPortion.id
        );

  if (FoodPortionsStates.matches(snapshot, "Loaded.Listing")) {
    return (
      <Page
        back={_back}
        subtitle={_foodLabel(food)}
        title="Portions"
        titleAction={
          <TextAction
            icon={Plus}
            label="New portion"
            onPress={() => {
              send(FoodPortionsEvents.Add());
            }}
          />
        }
      >
        {message === null ? null : (
          <Notice message={message} tone={messageTone} />
        )}
        {Array.isReadonlyArrayNonEmpty(food.portions) ? (
          <View>
            {food.portions.map((portion, index) => {
              const portionUsage = usage.portions.find(
                (candidate) => candidate.portionId === portion.id
              );
              const usedCount = portionUsage?.mealEntryCount ?? 0;
              return (
                <ListRow
                  accessibilityHint={
                    usedCount > 0
                      ? "Opens the portion to change it everywhere it is used"
                      : "Opens the portion to change it"
                  }
                  detail={`${formatNumber({ maximumFractionDigits: 2, value: portion.size.amount })} ${portion.size.unit === "l" ? "L" : portion.size.unit}`}
                  divider={index > 0}
                  key={portion.id}
                  leading={<IconTile icon={Ruler} tone="cool" />}
                  meta={
                    usedCount === 0
                      ? "Not used yet"
                      : `Used in ${usedCount} ${usedCount === 1 ? "entry" : "entries"}`
                  }
                  onPress={() => {
                    send(
                      FoodPortionsEvents.EditPortion({ portionId: portion.id })
                    );
                  }}
                  title={portion.name}
                  trailing={
                    usedCount > 0 ? (
                      <TextAction
                        accessibilityLabel={`Copy ${portion.name} as a new portion`}
                        icon={CopyPlus}
                        label="Copy"
                        onPress={() => {
                          send(
                            FoodPortionsEvents.CreateFromPortion({
                              portionId: portion.id,
                            })
                          );
                        }}
                      />
                    ) : (
                      <TextAction
                        accessibilityLabel={`Remove ${portion.name}`}
                        icon={Trash2}
                        label="Remove"
                        onPress={() => {
                          Alert.alert(
                            `Remove ${portion.name}?`,
                            "It is not used in any entry.",
                            [
                              { style: "cancel", text: "Keep" },
                              {
                                onPress: () => {
                                  send(
                                    FoodPortionsEvents.RemovePortion({
                                      portionId: portion.id,
                                    })
                                  );
                                },
                                style: "destructive",
                                text: "Remove",
                              },
                            ]
                          );
                        }}
                        tone="danger"
                      />
                    )
                  }
                />
              );
            })}
          </View>
        ) : (
          <View style={styles.empty}>
            <IconTile icon={Ruler} tone="cool" />
            <Text style={styles.emptyTitle}>No portions yet</Text>
            <Text style={styles.muted}>
              Add a name you use for this food, such as a slice or a scoop, and
              how much it is.
            </Text>
          </View>
        )}
      </Page>
    );
  }

  const addingBlankPortion =
    FoodPortionsStates.matches(snapshot, "Loaded.Adding") ||
    (FoodPortionsStates.matches(snapshot, "Loaded.SavingNew") &&
      selectedPortionId === null);
  if (addingBlankPortion) {
    const saving = FoodPortionsStates.matches(snapshot, "Loaded.SavingNew");
    const formIsValid = _formIsValid({
      food,
      form,
      exceptPortionId: undefined,
    });
    return (
      <PortionForm
        food={food}
        footer={
          <Button
            disabled={!formIsValid}
            icon={Save}
            loading={saving}
            onPress={() => {
              send(FoodPortionsEvents.Submit());
            }}
            style={styles.action}
          >
            Add portion
          </Button>
        }
        onBack={() => {
          send(FoodPortionsEvents.Cancel());
        }}
        title="New portion"
      >
        <Text style={styles.muted}>
          Entries already logged stay as they are.
        </Text>
        <PortionFields
          disabled={saving}
          form={form}
          onChange={(field, value) => {
            send(FoodPortionsEvents.ChangeForm({ field, value }));
          }}
        />
        {message === null ? null : <Notice message={message} tone="danger" />}
      </PortionForm>
    );
  }

  if (selectedPortion === undefined || selectedUsage === undefined) {
    return (
      <PortionForm
        food={food}
        onBack={() => {
          send(FoodPortionsEvents.Back());
        }}
        title="Portion"
      >
        <Notice message="This portion could not be found." tone="danger" />
      </PortionForm>
    );
  }

  const isUsed = selectedUsage.mealEntryCount > 0;
  if (FoodPortionsStates.matches(snapshot, "Loaded.Removing")) {
    return (
      <Page back={_back} title="Portions">
        <LoadingView message={`Removing ${selectedPortion.name}`} />
      </Page>
    );
  }

  const isNew =
    FoodPortionsStates.matches(snapshot, "Loaded.CreatingFromPortion") ||
    FoodPortionsStates.matches(snapshot, "Loaded.SavingNew");
  if (isNew || FoodPortionsStates.matches(snapshot, "Loaded.Edit")) {
    const saving =
      FoodPortionsStates.matches(snapshot, "Loaded.SavingNew") ||
      FoodPortionsStates.matches(snapshot, "Loaded.Edit.Saving");
    const reviewing = FoodPortionsStates.matches(
      snapshot,
      "Loaded.Edit.Previewing"
    );
    const formIsValid = _formIsValid({
      food,
      form,
      exceptPortionId: isNew ? undefined : selectedPortion.id,
    });
    const changes: string[] = [];
    if (form.name.trim() !== selectedPortion.name) {
      changes.push(`Name: “${selectedPortion.name}” → “${form.name.trim()}”`);
    }
    if (
      Number(form.amount) !== selectedPortion.size.amount ||
      form.unit !== selectedPortion.size.unit
    ) {
      changes.push(
        `Size: ${selectedPortion.size.amount} ${selectedPortion.size.unit} → ${form.amount} ${form.unit}`
      );
    }
    return (
      <>
        <PortionForm
          food={food}
          footer={
            <Button
              disabled={!formIsValid}
              icon={Save}
              loading={saving || reviewing}
              onPress={() => {
                send(FoodPortionsEvents.Submit());
              }}
              style={styles.action}
            >
              {isNew ? "Add portion" : isUsed ? "Review changes" : "Save"}
            </Button>
          }
          onBack={() => {
            send(FoodPortionsEvents.Cancel());
          }}
          title={isNew ? "New portion" : selectedPortion.name}
        >
          {isUsed && !isNew ? (
            <Notice
              message={`Saving updates ${selectedUsage.mealEntryCount} logged ${selectedUsage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(selectedUsage)}.`}
              tone="warning"
            />
          ) : (
            <Text style={styles.muted}>
              {isNew
                ? "Entries already logged stay as they are."
                : "Not used yet, so changes touch no logged entry."}
            </Text>
          )}
          <PortionFields
            disabled={saving || reviewing}
            form={form}
            onChange={(field, value) => {
              send(FoodPortionsEvents.ChangeForm({ field, value }));
            }}
          />
          {message === null ? null : <Notice message={message} tone="danger" />}
        </PortionForm>
        <ConfirmationDialog
          confirmLabel="Continue"
          message={`This portion is used in ${selectedUsage.mealEntryCount} meal ${selectedUsage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(selectedUsage)}. Any saved changes will apply to all of them.`}
          onCancel={() => {
            send(FoodPortionsEvents.Back());
          }}
          onConfirm={() => {
            send(FoodPortionsEvents.ConfirmChangeEverywhere());
          }}
          title="Change this portion everywhere?"
          visible={FoodPortionsStates.matches(snapshot, "Loaded.Edit.Warning")}
        />
        <ReviewDialog
          changes={changes}
          loading={FoodPortionsStates.matches(snapshot, "Loaded.Edit.Saving")}
          onCancel={() => {
            send(FoodPortionsEvents.Back());
          }}
          onConfirm={() => {
            send(FoodPortionsEvents.ConfirmChangeEverywhere());
          }}
          usage={selectedUsage}
          visible={
            FoodPortionsStates.matches(snapshot, "Loaded.Edit.Reviewing") ||
            FoodPortionsStates.matches(snapshot, "Loaded.Edit.Saving")
          }
        />
      </>
    );
  }

  return <Redirect href="/foods" />;
}

function PortionForm({
  children,
  food,
  footer,
  onBack,
  title,
}: {
  readonly children: React.ReactNode;
  readonly food: Domain.Food;
  readonly footer?: React.ReactNode;
  readonly onBack: () => void;
  readonly title: string;
}) {
  return (
    <Page
      back={{ label: "Portions", onPress: onBack }}
      footer={footer}
      subtitle={_foodLabel(food)}
      title={title}
    >
      {children}
    </Page>
  );
}

function PortionFields({
  disabled,
  form,
  onChange,
}: {
  readonly disabled: boolean;
  readonly form: PortionFormValues;
  readonly onChange: (field: PortionFormField, value: string) => void;
}) {
  return (
    <Group title="Portion">
      <View style={styles.stack}>
        <Field
          editable={!disabled}
          label="Portion name"
          onChangeText={(value) => onChange("name", value)}
          placeholder="Scoop"
          value={form.name}
        />
        <NumberField
          editable={!disabled}
          label={`One ${form.name.trim() || "portion"} equals`}
          onChangeText={(value) => onChange("amount", value)}
          placeholder="30"
          rightElement={
            <MeasurementUnitSelect
              disabled={disabled}
              onSelect={(unit) => onChange("unit", unit)}
              selectedUnit={form.unit}
              title="Portion unit"
              units={["g", "kg", "oz", "lb", "ml", "l"]}
            />
          }
          value={form.amount}
        />
      </View>
    </Group>
  );
}

function ConfirmationDialog({
  confirmLabel,
  message,
  onCancel,
  onConfirm,
  title,
  visible,
}: {
  readonly confirmLabel: string;
  readonly message: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly title: string;
  readonly visible: boolean;
}) {
  return (
    <Dialog
      actions={
        <>
          <Button onPress={onCancel} style={styles.action} variant="secondary">
            Cancel
          </Button>
          <Button onPress={onConfirm} style={styles.action}>
            {confirmLabel}
          </Button>
        </>
      }
      icon={{ icon: ShieldAlert, tone: "warm" }}
      onDismiss={onCancel}
      title={title}
      visible={visible}
    >
      <ScrollView style={styles.dialogScroll}>
        <Text style={styles.dialogMessage}>{message}</Text>
      </ScrollView>
    </Dialog>
  );
}

function ReviewDialog({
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
  readonly usage: Foods.FoodPortionUsage;
  readonly visible: boolean;
}) {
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
            variant="danger"
          >
            Confirm changes
          </Button>
        </>
      }
      icon={{ icon: ShieldAlert, tone: "warm" }}
      onDismiss={loading ? null : onCancel}
      subtitle={
        usage.mealEntryCount === 0
          ? "No logged entry changes."
          : `Updates ${usage.mealEntryCount} logged ${usage.mealEntryCount === 1 ? "entry" : "entries"}${_usageDateRange(usage)}. This cannot be undone.`
      }
      title="Review portion changes"
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.dialogScrollContent}
        style={styles.dialogScroll}
      >
        {changes.map((change) => (
          <Text key={change} style={styles.dialogChange}>
            {change}
          </Text>
        ))}
      </ScrollView>
    </Dialog>
  );
}

function _formIsValid({
  exceptPortionId,
  food,
  form,
}: {
  readonly exceptPortionId: Domain.FoodPortionId | undefined;
  readonly food: Domain.Food;
  readonly form: PortionFormValues;
}) {
  const normalizedName = form.name.trim().toLocaleLowerCase();
  const amount = Number(form.amount);
  return (
    normalizedName !== "" &&
    Number.isFinite(amount) &&
    amount > 0 &&
    !food.portions.some(
      (portion) =>
        portion.id !== exceptPortionId &&
        portion.name.trim().toLocaleLowerCase() === normalizedName
    )
  );
}

function _usageDateRange(usage: Foods.FoodPortionUsage) {
  if (usage.firstDateKey === undefined || usage.lastDateKey === undefined)
    return "";
  const first = formatShortDate({ dateKey: usage.firstDateKey });
  return usage.firstDateKey === usage.lastDateKey
    ? ` on ${first}`
    : ` between ${first} and ${formatShortDate({ dateKey: usage.lastDateKey })}`;
}

const _back = {
  label: "Food",
  onPress: () => {
    router.back();
  },
};

function _foodLabel(food: Domain.Food) {
  return [food.name, food.brand]
    .filter((part) => part !== undefined)
    .join(" · ");
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  action: { minWidth: 0, flex: 1 },
  empty: {
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  emptyTitle: {
    ...textStyle.heading,
  },
  muted: {
    ...textStyle.small,
    color: color.textMuted,
  },
  dialogScroll: { flexGrow: 0 },
  dialogScrollContent: { gap: spacing.sm },
  dialogChange: {
    ...textStyle.body,
  },
  dialogMessage: {
    ...textStyle.body,
    color: color.textMuted,
  },
});
