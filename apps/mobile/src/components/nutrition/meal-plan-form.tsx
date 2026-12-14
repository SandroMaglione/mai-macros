import { MealPlanFormMachine } from "@mai/machines";
import type { Domain, MealPlans } from "@mai/nutrition";
import { InputSelect } from "@/components/ui/input-select";
import {
  nutrientTargetLabels,
  nutrientTargetOptions,
} from "@/lib/nutrient-target-label";
import { formatNumber } from "@/lib/format";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/ui/row";
import { Field, NumberField } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useChildMachine, useMachine } from "@/hooks/use-machine";
import {
  DisclosureCardEvents,
  DisclosureCardMachine,
  DisclosureCardStates,
} from "@/machines/disclosure-card-machine";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option } from "effect";
import { Plus, Save, Trash2 } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

type PlanTargetField = {
  readonly accentColor: string;
  readonly label: string;
  readonly name: MealPlanFormMachine.MealPlanTargetFieldName;
  readonly nutrient: keyof Domain.PlanTargetRules;
  readonly placeholder: string;
  readonly required: boolean;
};

const macroTargetFields: readonly PlanTargetField[] = [
  {
    accentColor: color.nutritionProtein,
    label: "Protein",
    name: "proteinTargetGrams",
    nutrient: "proteinGrams",
    placeholder: "160",
    required: true,
  },
  {
    accentColor: color.nutritionCarbs,
    label: "Carbs",
    name: "carbsTargetGrams",
    nutrient: "carbsGrams",
    placeholder: "220",
    required: true,
  },
  {
    accentColor: color.nutritionFat,
    label: "Fat",
    name: "fatTargetGrams",
    nutrient: "fatGrams",
    placeholder: "70",
    required: true,
  },
];

const nutrientTargetFields: readonly PlanTargetField[] = [
  {
    accentColor: color.nutritionFiber,
    label: "Fiber",
    name: "fiberTargetGrams",
    nutrient: "fiberGrams",
    placeholder: "30",
    required: false,
  },
  {
    accentColor: color.nutritionSugar,
    label: "Sugar",
    name: "sugarTargetGrams",
    nutrient: "sugarGrams",
    placeholder: "50",
    required: false,
  },
  {
    accentColor: color.nutritionFat,
    label: "Saturated fat",
    name: "saturatedFatTargetGrams",
    nutrient: "saturatedFatGrams",
    placeholder: "20",
    required: false,
  },
  {
    accentColor: color.nutritionSalt,
    label: "Salt",
    name: "saltTargetGrams",
    nutrient: "saltGrams",
    placeholder: "6",
    required: false,
  },
];

export function MealPlanForm({
  action,
  backLabel = "Back",
  canNavigateBack = true,
  errorMessage,
  initialPlan,
  isSubmitting,
  onBack,
  onSubmit,
}: {
  readonly action: "create" | "edit";
  readonly backLabel?: string;
  readonly canNavigateBack?: boolean;
  readonly errorMessage?: string;
  readonly initialPlan: Domain.Plan | null;
  readonly isSubmitting: boolean;
  readonly onBack: () => void;
  readonly onSubmit: (input: MealPlans.CreateMealPlanInput) => void;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    AtomMachine.make(MealPlanFormMachine.MealPlanFormMachine, { initialPlan })
  );
  const { values } = snapshot.value;
  const [mealsSnapshot, sendMeals] = useChildMachine(
    machine.child(MealPlanFormMachine.MealPlanMealsChild)
  );
  const meals = Option.match(mealsSnapshot, {
    onNone: () => [],
    onSome: ({ value }) => value.meals,
  });
  const isCreating = action === "create";
  const title = isCreating
    ? "New plan"
    : initialPlan === null
      ? "Edit plan"
      : initialPlan.name;
  const submitText = isCreating ? "Create plan" : "Save plan";
  const SubmitIcon = isCreating ? Plus : Save;
  const energyKcal = MealPlanFormMachine.calculateMealPlanEnergyKcalFromValues({
    values,
  });
  const submitButton = (
    <Button
      disabled={isSubmitting}
      icon={SubmitIcon}
      loading={isSubmitting}
      onPress={() => {
        onSubmit(
          MealPlanFormMachine.createMealPlanInputFromValues({
            meals,
            values,
          })
        );
      }}
      style={styles.footerButton}
    >
      {submitText}
    </Button>
  );

  return (
    <Page
      back={canNavigateBack ? { label: backLabel, onPress: onBack } : undefined}
      footer={submitButton}
      title={title}
    >
      {errorMessage === undefined ? null : (
        <Notice message={errorMessage} title="Plan not saved" tone="danger" />
      )}

      <View style={styles.energyPanel}>
        <View style={styles.energyValueGroup}>
          <Text
            accessibilityLabel={`${formatNumber({ maximumFractionDigits: 0, value: energyKcal })} kilocalories from the macros`}
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            style={styles.energyValue}
          >
            {formatNumber({
              maximumFractionDigits: 0,
              value: energyKcal,
            })}
            <Text style={styles.energyUnit}> kcal</Text>
          </Text>
          <Text style={styles.energyHint}>Worked out from the macros</Text>
        </View>
        <TargetRuleSelect
          label="Calories"
          rule={values.targetRules.energyKcal}
          disabled={isSubmitting}
          onSelect={(rule) => {
            send(
              MealPlanFormMachine.MealPlanFormEvents.ChangeTargetRule({
                nutrient: "energyKcal",
                rule,
              })
            );
          }}
        />
      </View>

      <Field
        autoCapitalize="words"
        autoCorrect={false}
        editable={!isSubmitting}
        label="Name"
        onChangeText={(value) => {
          send(
            MealPlanFormMachine.MealPlanFormEvents.ChangeField({
              name: "name",
              value,
            })
          );
        }}
        placeholder="Training day"
        returnKeyType="next"
        value={values.name}
      />

      <Group title="Macros">
        <View style={styles.targetList}>
          {macroTargetFields.map((field) => (
            <PlanTargetInput
              field={field}
              rule={values.targetRules[field.nutrient]}
              onChangeRule={(rule) => {
                send(
                  MealPlanFormMachine.MealPlanFormEvents.ChangeTargetRule({
                    nutrient: field.nutrient,
                    rule,
                  })
                );
              }}
              isSubmitting={isSubmitting}
              key={field.name}
              onChangeText={(value) => {
                send(
                  MealPlanFormMachine.MealPlanFormEvents.ChangeField({
                    name: field.name,
                    value,
                  })
                );
              }}
              value={values[field.name]}
            />
          ))}
        </View>
        <MoreTargets>
          <View style={styles.targetList}>
            {nutrientTargetFields.map((field) => (
              <PlanTargetInput
                field={field}
                rule={values.targetRules[field.nutrient]}
                onChangeRule={(rule) => {
                  send(
                    MealPlanFormMachine.MealPlanFormEvents.ChangeTargetRule({
                      nutrient: field.nutrient,
                      rule,
                    })
                  );
                }}
                isSubmitting={isSubmitting}
                key={field.name}
                onChangeText={(value) => {
                  send(
                    MealPlanFormMachine.MealPlanFormEvents.ChangeField({
                      name: field.name,
                      value,
                    })
                  );
                }}
                value={values[field.name]}
              />
            ))}
          </View>
        </MoreTargets>
      </Group>

      <Group
        action={
          <TextAction
            disabled={isSubmitting}
            icon={Plus}
            label="Add meal"
            onPress={() => {
              sendMeals(MealPlanFormMachine.MealPlanMealsEvents.AddMeal());
            }}
          />
        }
        title="Meals"
      >
        <View style={styles.mealSection}>
          {meals.map((meal, index) => (
            <View key={meal.id ?? index} style={styles.mealRow}>
              <Field
                accessibilityLabel={`Meal ${index + 1} name`}
                autoCapitalize="words"
                autoCorrect={false}
                editable={!isSubmitting}
                onChangeText={(value) => {
                  sendMeals(
                    MealPlanFormMachine.MealPlanMealsEvents.ChangeMealName({
                      index,
                      value,
                    })
                  );
                }}
                placeholder="Meal name"
                returnKeyType="next"
                style={styles.mealNameField}
                value={meal.name}
              />
              <MealRemoveButton
                disabled={isSubmitting}
                index={index}
                onPress={() => {
                  sendMeals(
                    MealPlanFormMachine.MealPlanMealsEvents.RemoveMeal({
                      index,
                    })
                  );
                }}
              />
            </View>
          ))}
        </View>
      </Group>
    </Page>
  );
}

function MoreTargets({ children }: { readonly children: ReactNode }) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(DisclosureCardMachine)
  );
  const expanded = DisclosureCardStates.matches(snapshot, "Expanded");

  return (
    <>
      <Row
        accessibilityLabel={`${expanded ? "Hide" : "Show"} more targets`}
        chevron={expanded ? "up" : "down"}
        divider={false}
        expanded={expanded}
        onPress={() => {
          send(DisclosureCardEvents.Toggle());
        }}
        title="More targets"
        titleColor={color.textMuted}
      />
      {expanded ? children : null}
    </>
  );
}

function PlanTargetInput({
  field,
  rule,
  onChangeRule,
  isSubmitting,
  onChangeText,
  value,
}: {
  readonly field: PlanTargetField;
  readonly rule: Domain.NutrientTargetSemantics;
  readonly onChangeRule: (rule: Domain.NutrientTargetSemantics) => void;
  readonly isSubmitting: boolean;
  readonly onChangeText: (value: string) => void;
  readonly value: string;
}) {
  return (
    <View style={styles.targetRow}>
      <Text
        numberOfLines={1}
        style={[styles.targetLabel, { color: field.accentColor }]}
      >
        {field.label}
      </Text>
      <NumberField
        accessibilityLabel={`${field.label} target in grams`}
        editable={!isSubmitting}
        onChangeText={onChangeText}
        placeholder={field.placeholder}
        rightElement={
          <View style={styles.targetTrailing}>
            <Text style={styles.unit}>g</Text>
            <View style={styles.targetDivider} />
            <TargetRuleSelect
              label={field.label}
              rule={rule}
              disabled={isSubmitting}
              onSelect={onChangeRule}
            />
          </View>
        }
        style={styles.targetControl}
        value={value}
      />
    </View>
  );
}

function TargetRuleSelect({
  label,
  rule,
  disabled,
  onSelect,
}: {
  readonly label: string;
  readonly rule: Domain.NutrientTargetSemantics;
  readonly disabled: boolean;
  readonly onSelect: (rule: Domain.NutrientTargetSemantics) => void;
}) {
  return (
    <InputSelect
      title={`${label} target`}
      selectedValue={rule}
      triggerLabel={nutrientTargetLabels[rule].label}
      options={nutrientTargetOptions}
      disabled={disabled}
      onSelect={onSelect}
    />
  );
}

function MealRemoveButton({
  disabled,
  index,
  onPress,
}: {
  readonly disabled: boolean;
  readonly index: number;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`Remove meal ${index + 1}`}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.mealRemoveButton,
        pressed && !disabled ? styles.mealRemoveButtonPressed : null,
        disabled ? styles.mealRemoveButtonDisabled : null,
      ]}
    >
      <Trash2 color={color.dangerText} size={18} strokeWidth={2.6} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  targetList: {
    gap: spacing.md,
  },
  mealSection: {
    gap: spacing.md,
  },
  mealRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  mealNameField: {
    minWidth: 0,
    flex: 1,
  },
  mealRemoveButton: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
    backgroundColor: color.dangerBg,
  },
  mealRemoveButtonPressed: {
    opacity: 0.84,
  },
  mealRemoveButtonDisabled: {
    opacity: 0.48,
  },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  targetLabel: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
  targetControl: {
    width: 216,
    flexShrink: 0,
  },
  targetTrailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  targetDivider: {
    width: StyleSheet.hairlineWidth * 2,
    height: spacing.xl,
    backgroundColor: color.controlBorder,
  },
  unit: {
    ...textStyle.caption,
  },
  energyPanel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  energyValueGroup: {
    minWidth: 0,
    flexShrink: 1,
    gap: spacing.xxs,
  },
  energyValue: {
    ...textStyle.hero,
    color: color.nutritionEnergy,
  },
  energyUnit: {
    ...textStyle.heading,
    color: color.textMuted,
  },
  energyHint: {
    ...textStyle.caption,
  },
  footerButton: {
    flex: 1,
  },
});
