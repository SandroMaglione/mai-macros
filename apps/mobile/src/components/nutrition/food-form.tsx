import { Button } from "@/components/ui/button";
import { DisclosureCard } from "@/components/ui/disclosure-card";
import { Field, NumberField } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { useChildMachine } from "@/hooks/use-machine";
import {
  foodNutrientOverviewFromFormValues,
  foodNutrientOverviewPrimaryLabel,
} from "@/lib/format";
import { measurementUnitFromValue } from "@/lib/food-measurements";
import { color, spacing, textStyle } from "@/theme/tokens";
import { nutrientFieldColors } from "@/theme/nutrient-field-colors";
import { useAtomSet } from "@effect/atom-react";
import { FoodFormMachine } from "@mai/machines";
import type { Foods } from "@mai/nutrition";
import type { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option } from "effect";
import type { ReactNode } from "react";
import {
  BadgeEuro,
  ListPlus,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Trash2,
} from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import {
  FoodQuickInputTextField,
  FoodQuickInputFeedback,
} from "./food-quick-input";
import { FoodNutrientOverview } from "./food-nutrient-overview";
import { FoodPriceInputFields } from "./food-price-fields";
import { MeasurementUnitSelect } from "./measurement-unit-select";

export type FoodFormAtom = AtomMachine.ChildMachineAtom<
  typeof FoodFormMachine.FoodFormChild
>;

type FoodNutrientField = {
  readonly accentColor: string;
  readonly label: string;
  readonly name: FoodFormMachine.FoodNutrientFieldName;
  readonly placeholder: string;
  readonly required: boolean;
  readonly unit: "g" | "kcal";
};

const nutritionFields: readonly FoodNutrientField[] = [
  {
    accentColor: nutrientFieldColors.energyKcal,
    label: "Calories",
    name: "energyKcal",
    placeholder: "62",
    required: true,
    unit: "kcal",
  },
  {
    accentColor: nutrientFieldColors.fatGrams,
    label: "Fat",
    name: "fatGrams",
    placeholder: "0.4",
    required: true,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.saturatedFatGrams,
    label: "Saturated fat",
    name: "saturatedFatGrams",
    placeholder: "0.1",
    required: false,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.carbsGrams,
    label: "Carbs",
    name: "carbsGrams",
    placeholder: "3.6",
    required: true,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.sugarGrams,
    label: "Sugar",
    name: "sugarGrams",
    placeholder: "3.2",
    required: false,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.fiberGrams,
    label: "Fiber",
    name: "fiberGrams",
    placeholder: "0",
    required: false,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.proteinGrams,
    label: "Protein",
    name: "proteinGrams",
    placeholder: "10",
    required: true,
    unit: "g",
  },
  {
    accentColor: nutrientFieldColors.saltGrams,
    label: "Salt",
    name: "saltGrams",
    placeholder: "0.1",
    required: false,
    unit: "g",
  },
];

export function FoodForm({
  action,
  backLabel = "Back",
  disabled,
  feedback,
  hasFailed,
  heading,
  foodForm,
  layout = "screen",
  onBack,
  portionUsage = [],
  showMassVolumeConversion = true,
  showPortions = true,
  submitLabel,
  intro,
}: {
  readonly action: "create" | "edit";
  readonly backLabel?: string;
  readonly disabled: boolean;
  readonly feedback?: {
    readonly message: string;
    readonly title?: string;
    readonly tone: "danger" | "neutral" | "success";
  };
  readonly foodForm: FoodFormAtom;
  readonly hasFailed: boolean;
  readonly heading?: string;
  readonly intro?: ReactNode;
  readonly layout?: "screen" | "embedded";
  readonly onBack: () => void;
  readonly portionUsage?: readonly Foods.FoodPortionUsage[];
  readonly showMassVolumeConversion?: boolean;
  readonly showPortions?: boolean;
  readonly submitLabel?: string;
}) {
  const [foodFormSnapshot, send] = useChildMachine(foodForm);

  if (Option.isNone(foodFormSnapshot)) {
    return null;
  }

  const {
    formValues,
    numberWarnings,
    portions,
    quickInput,
    quickInputParseResult,
  } = foodFormSnapshot.value.value;
  const isCreating = action === "create";
  const portionsAreValid = FoodFormMachine.foodPortionFormValuesAreValid({
    portions,
  });
  const initialPriceIsValid =
    FoodFormMachine.foodInitialPriceFormValuesAreValid({
      formValues,
    });
  const title = heading ?? (isCreating ? "Create food" : "Edit food");
  const submitText =
    submitLabel ??
    (hasFailed ? "Try again" : isCreating ? title : "Review changes");
  const SubmitIcon = hasFailed ? RotateCcw : isCreating ? Plus : Save;
  const form = (
    <View style={styles.form}>
      <FoodQuickInputTextField
        disabled={disabled}
        input={quickInput}
        onChangeText={(input) =>
          send(FoodFormMachine.FoodFormEvents.ChangeQuickInput({ input }))
        }
      />

      {intro}

      <FoodFormFields
        foodForm={foodForm}
        disabled={disabled}
        portions={portions}
        portionUsage={portionUsage}
        showInitialPrice={isCreating}
        showMassVolumeConversion={showMassVolumeConversion}
        showPortions={showPortions}
        values={formValues}
      />

      <View style={styles.reviewSection}>
        <FoodFormOverview values={formValues} />
      </View>

      <FoodNumberWarnings warnings={numberWarnings} />

      <FoodQuickInputFeedback
        issues={quickInputParseResult.issues.map((issue) => issue.message)}
      />

      {feedback === undefined ? null : (
        <Notice
          message={feedback.message}
          title={feedback.title}
          tone={feedback.tone}
        />
      )}
    </View>
  );
  const submitButton = (
    <Button
      disabled={disabled || !portionsAreValid || !initialPriceIsValid}
      icon={SubmitIcon}
      loading={disabled}
      onPress={() => {
        send(FoodFormMachine.FoodFormEvents.Submit());
      }}
      style={styles.footerButton}
    >
      {submitText}
    </Button>
  );

  if (layout === "embedded") {
    return (
      <KeyboardAwareScrollView
        alwaysBounceVertical={false}
        bottomOffset={spacing.lg}
        contentContainerStyle={styles.embeddedContent}
        keyboardShouldPersistTaps="handled"
        style={styles.embeddedScroll}
      >
        {form}
        <View style={styles.inlineSubmit}>{submitButton}</View>
      </KeyboardAwareScrollView>
    );
  }

  return (
    <Page
      back={{ label: backLabel, onPress: onBack }}
      footer={submitButton}
      title={title}
    >
      {form}
    </Page>
  );
}

function FoodFormFields({
  foodForm,
  disabled,
  portions,
  portionUsage,
  showInitialPrice,
  showMassVolumeConversion,
  showPortions,
  values,
}: {
  readonly disabled: boolean;
  readonly foodForm: FoodFormAtom;
  readonly portions: readonly FoodFormMachine.FoodPortionFormValue[];
  readonly portionUsage: readonly Foods.FoodPortionUsage[];
  readonly showInitialPrice: boolean;
  readonly showMassVolumeConversion: boolean;
  readonly showPortions: boolean;
  readonly values: FoodFormMachine.FoodFormValues;
}) {
  const send = useAtomSet(foodForm.send);
  const portionErrors = FoodFormMachine.foodPortionFormErrorsFromValues({
    portions,
  });
  const portionsAreValid = FoodFormMachine.foodPortionFormValuesAreValid({
    portions,
  });
  const initialPriceError = FoodFormMachine.foodInitialPriceFormErrorFromValues(
    { formValues: values }
  );

  return (
    <>
      <Group title="Food">
        <View style={styles.fieldGroup}>
          <Field
            autoCapitalize="words"
            autoCorrect={false}
            editable={!disabled}
            label="Name"
            onChangeText={(value) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "name",
                  value,
                })
              );
            }}
            placeholder="Greek yogurt"
            returnKeyType="next"
            value={values.name}
          />
          <Field
            autoCapitalize="words"
            autoCorrect={false}
            editable={!disabled}
            label="Brand"
            onChangeText={(value) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "brand",
                  value,
                })
              );
            }}
            placeholder="Mai"
            returnKeyType="next"
            value={values.brand}
          />
        </View>
      </Group>

      <Group title="Nutrition">
        <View style={styles.fieldGroup}>
          <NumberField
            editable={!disabled}
            label="Nutrition values per"
            onChangeText={(value) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "nutritionReferenceAmount",
                  value,
                })
              );
            }}
            placeholder="100"
            rightElement={
              <MeasurementUnitSelect
                disabled={disabled}
                onSelect={(unit) => {
                  send(
                    FoodFormMachine.FoodFormEvents.ChangeFormValue({
                      name: "nutritionReferenceUnit",
                      value: unit,
                    })
                  );
                }}
                selectedUnit={measurementUnitFromValue({
                  fallback: "g",
                  value: values.nutritionReferenceUnit,
                })}
                title="Nutrition reference unit"
                units={["g", "kg", "oz", "lb", "ml", "l"]}
              />
            }
            value={values.nutritionReferenceAmount}
          />
          <View style={styles.nutrientGrid}>
            {nutritionFields
              .filter((field) => field.required)
              .map((field) => (
                <FoodNutrientInput
                  foodForm={foodForm}
                  disabled={disabled}
                  field={field}
                  key={field.name}
                  value={values[field.name]}
                />
              ))}
          </View>
        </View>
        <DisclosureCard
          detail={nutritionFields
            .filter((field) => !field.required)
            .map((field) => field.label)
            .join(", ")}
          icon={ListPlus}
          title="More nutrients"
          tone="accent"
        >
          <View style={styles.nutrientGrid}>
            {nutritionFields
              .filter((field) => !field.required)
              .map((field) => (
                <FoodNutrientInput
                  foodForm={foodForm}
                  disabled={disabled}
                  field={field}
                  key={field.name}
                  value={values[field.name]}
                />
              ))}
          </View>
        </DisclosureCard>
      </Group>

      {showPortions ? (
        <Group
          description="A name you use for this food, and the amount one portion is."
          title="Portions"
        >
          <View style={styles.fieldGroup}>
            {portions.map((portion, index) => {
              const usage =
                portion.id === undefined
                  ? undefined
                  : portionUsage.find(
                      (candidate) => candidate.portionId === portion.id
                    );
              const isUsed = (usage?.mealEntryCount ?? 0) > 0;

              return (
                <View
                  key={portion.id ?? `new-${index}`}
                  style={styles.portionCard}
                >
                  {isUsed ? (
                    <Notice
                      message={`Used in ${usage?.mealEntryCount ?? 0} meal ${usage?.mealEntryCount === 1 ? "entry" : "entries"}. This portion cannot be changed or removed.`}
                      tone="neutral"
                    />
                  ) : portion.id === undefined ? null : (
                    <Notice
                      message="Never used. You can edit or remove this portion freely."
                      tone="neutral"
                    />
                  )}
                  <Field
                    editable={!disabled && !isUsed}
                    error={portionErrors[index]?.name}
                    label="Portion name"
                    onChangeText={(value) => {
                      send(
                        FoodFormMachine.FoodFormEvents.ChangePortion({
                          field: "name",
                          index,
                          value,
                        })
                      );
                    }}
                    placeholder="X"
                    value={portion.name}
                  />
                  <NumberField
                    editable={!disabled && !isUsed}
                    error={portionErrors[index]?.amount}
                    label={`One ${portion.name.trim() || "portion"} equals`}
                    onChangeText={(value) => {
                      send(
                        FoodFormMachine.FoodFormEvents.ChangePortion({
                          field: "amount",
                          index,
                          value,
                        })
                      );
                    }}
                    placeholder="250"
                    rightElement={
                      <MeasurementUnitSelect
                        disabled={disabled || isUsed}
                        onSelect={(unit) => {
                          send(
                            FoodFormMachine.FoodFormEvents.ChangePortion({
                              field: "unit",
                              index,
                              value: unit,
                            })
                          );
                        }}
                        selectedUnit={portion.unit}
                        title={`${portion.name.trim() || "Portion"} unit`}
                        units={["g", "kg", "oz", "lb", "ml", "l"]}
                      />
                    }
                    value={portion.amount}
                  />
                  {isUsed ? null : (
                    <Button
                      disabled={disabled}
                      icon={Trash2}
                      onPress={() => {
                        send(
                          FoodFormMachine.FoodFormEvents.RemovePortion({
                            index,
                          })
                        );
                      }}
                      variant="ghost"
                    >
                      Remove portion
                    </Button>
                  )}
                </View>
              );
            })}
            <Button
              disabled={disabled || !portionsAreValid}
              icon={Plus}
              onPress={() => {
                send(FoodFormMachine.FoodFormEvents.AddPortion());
              }}
              variant="secondary"
            >
              Add portion
            </Button>
          </View>
        </Group>
      ) : null}

      {showInitialPrice ? (
        <DisclosureCard
          detail="Optional"
          icon={BadgeEuro}
          title="Price"
          tone="warm"
        >
          <FoodPriceInputFields
            disabled={disabled}
            onPriceChange={(value) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "initialPriceValue",
                  value,
                })
              );
            }}
            onQuantityChange={(value) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "initialPriceQuantity",
                  value,
                })
              );
            }}
            onQuantityUnitChange={(unit) => {
              send(
                FoodFormMachine.FoodFormEvents.ChangeFormValue({
                  name: "initialPriceQuantityUnit",
                  value: unit,
                })
              );
            }}
            price={values.initialPriceValue}
            priceError={initialPriceError.price}
            quantity={values.initialPriceQuantity}
            quantityError={initialPriceError.quantity}
            quantityUnit={measurementUnitFromValue({
              fallback: "kg",
              value: values.initialPriceQuantityUnit,
            })}
          />
        </DisclosureCard>
      ) : null}

      {showMassVolumeConversion ? (
        <DisclosureCard
          detail="Optional, for example 1 kg = 1 L"
          icon={Scale}
          title="Weight and volume"
          tone="ok"
        >
          <View style={styles.disclosureContent}>
            <Text style={styles.helperText}>
              How weight and volume compare for this food. Prices by volume then
              also work for food logged by weight, and the other way round.
            </Text>
            <View style={styles.fieldGroup}>
              <NumberField
                editable={!disabled}
                label="Mass amount"
                onChangeText={(value) => {
                  send(
                    FoodFormMachine.FoodFormEvents.ChangeFormValue({
                      name: "conversionMassAmount",
                      value,
                    })
                  );
                }}
                placeholder="103"
                rightElement={
                  <MeasurementUnitSelect
                    disabled={disabled}
                    onSelect={(unit) => {
                      send(
                        FoodFormMachine.FoodFormEvents.ChangeFormValue({
                          name: "conversionMassUnit",
                          value: unit,
                        })
                      );
                    }}
                    selectedUnit={measurementUnitFromValue({
                      fallback: "g",
                      value: values.conversionMassUnit,
                    })}
                    title="Mass unit"
                    units={["g", "kg", "oz", "lb"]}
                  />
                }
                value={values.conversionMassAmount}
              />
              <NumberField
                editable={!disabled}
                label="Equivalent volume"
                onChangeText={(value) => {
                  send(
                    FoodFormMachine.FoodFormEvents.ChangeFormValue({
                      name: "conversionVolumeAmount",
                      value,
                    })
                  );
                }}
                placeholder="100"
                rightElement={
                  <MeasurementUnitSelect
                    disabled={disabled}
                    onSelect={(unit) => {
                      send(
                        FoodFormMachine.FoodFormEvents.ChangeFormValue({
                          name: "conversionVolumeUnit",
                          value: unit,
                        })
                      );
                    }}
                    selectedUnit={measurementUnitFromValue({
                      fallback: "ml",
                      value: values.conversionVolumeUnit,
                    })}
                    title="Volume unit"
                    units={["ml", "l"]}
                  />
                }
                value={values.conversionVolumeAmount}
              />
            </View>
          </View>
        </DisclosureCard>
      ) : null}
    </>
  );
}

function FoodNutrientInput({
  disabled,
  field,
  foodForm,
  value,
}: {
  readonly disabled: boolean;
  readonly field: FoodNutrientField;
  readonly foodForm: FoodFormAtom;
  readonly value: string;
}) {
  const send = useAtomSet(foodForm.send);

  return (
    <View style={styles.nutrientField}>
      <Text style={[styles.nutrientLabel, { color: field.accentColor }]}>
        {field.label}
      </Text>
      <NumberField
        editable={!disabled}
        onChangeText={(nextValue) => {
          send(
            FoodFormMachine.FoodFormEvents.ChangeFormValue({
              name: field.name,
              value: nextValue,
            })
          );
        }}
        placeholder={field.placeholder}
        rightElement={<Text style={styles.unit}>{field.unit}</Text>}
        value={value}
      />
    </View>
  );
}

function FoodNumberWarnings({
  warnings,
}: {
  readonly warnings: readonly FoodFormMachine.FoodNumberWarning[];
}) {
  if (!Array.isReadonlyArrayNonEmpty(warnings)) {
    return null;
  }

  return (
    <View style={styles.noticeStack}>
      {warnings.map((warning) => (
        <Notice
          key={`${warning.field ?? "food"}:${warning.message}`}
          message={warning.message}
          tone="warning"
        />
      ))}
    </View>
  );
}

function FoodFormOverview({
  values,
}: {
  readonly values: FoodFormMachine.FoodFormValues;
}) {
  return (
    <FoodNutrientOverview
      brand={_optionalTrimmedText(values.brand)}
      name={_optionalTrimmedText(values.name) ?? "Unnamed food"}
      nutrients={foodNutrientOverviewFromFormValues({ values })}
      primaryLabel={foodNutrientOverviewPrimaryLabel({ values })}
      secondaryLabel={`per ${values.nutritionReferenceAmount || "…"} ${values.nutritionReferenceUnit}`}
    />
  );
}

function _optionalTrimmedText(value: string) {
  const trimmedValue = value.trim();

  return trimmedValue === "" ? undefined : trimmedValue;
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.section,
  },
  embeddedScroll: {
    flex: 1,
  },
  embeddedContent: {
    gap: spacing.section,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xxl,
  },
  inlineSubmit: {
    flexDirection: "row",
  },
  fieldGroup: {
    gap: spacing.lg,
  },
  nutrientGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.lg,
  },
  disclosureContent: {
    gap: spacing.lg,
  },
  helperText: {
    ...textStyle.small,
  },
  portionCard: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  nutrientField: {
    minWidth: spacing.huge * 3.5,
    flexBasis: 0,
    flexGrow: 1,
    gap: spacing.xs,
  },
  nutrientLabel: {
    ...textStyle.small,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  unit: {
    ...textStyle.caption,
  },
  noticeStack: {
    gap: spacing.sm,
  },
  reviewSection: {
    gap: spacing.xl,
    paddingTop: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  footerButton: {
    flex: 1,
  },
});
