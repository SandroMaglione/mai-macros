import { MealPlanForm } from "@/components/nutrition/meal-plan-form";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { PortionStrip } from "@/components/ui/portion-strip";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { formatNumber } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import { nutrientTargetLabels } from "@/lib/nutrient-target-label";
import {
  PlansEvents,
  PlansMachine,
  PlansSource,
  PlansStates,
  type PlansRouteData,
  type PlansTabIndex,
} from "@/machines/plans-machine";
import { color, radius, spacing, textStyle } from "@/theme/tokens";
import { Domain, Reporting, type MealPlans } from "@mai/nutrition";
import { Array, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { PenLine, Plus } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

const PlansSearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
  source: Schema.optionalKey(PlansSource),
});

export default function PlansScreen() {
  const search = useSchemaLocalSearchParams(PlansSearchParams);

  if (Option.isNone(search)) {
    return <Redirect href="/" />;
  }

  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(PlansMachine, {
      dateKey: search.value.dateKey,
      source: search.value.source,
    })
  );

  return Option.match(PlansStates.get(snapshot, "Loaded"), {
    onNone: () => (
      <Page title="Meal plans">
        <LoadingView message="Loading plans" />
      </Page>
    ),
    onSome: (loaded) => (
      <ReadyPlansScreen
        activeTab={loaded.activeTab}
        data={loaded.data}
        disabled={
          PlansStates.matches(snapshot, "Loaded.ChangingPlan") ||
          PlansStates.matches(snapshot, "Loaded.SavingPlan")
        }
        editingPlan={loaded.editingPlan}
        notice={loaded.notice}
        returnDateKey={search.value.dateKey}
        source={search.value.source}
        onChangePlan={(plan) => {
          send(PlansEvents.ChangePlan({ plan }));
        }}
        onClearEditPlan={() => {
          send(PlansEvents.ClearEditPlan());
        }}
        onCreatePlan={(input) => {
          send(PlansEvents.CreatePlan({ input }));
        }}
        onRevisePlan={(plan, input) => {
          send(PlansEvents.RevisePlan({ input, plan }));
        }}
        onSelectEditPlan={(plan) => {
          send(PlansEvents.SelectEditPlan({ plan }));
        }}
        onSelectTab={(index) => {
          send(
            PlansEvents.SelectTab({
              index: index === 0 ? 0 : index === 1 ? 1 : 2,
            })
          );
        }}
      />
    ),
  });
}

function ReadyPlansScreen({
  activeTab,
  data,
  disabled,
  editingPlan,
  notice,
  returnDateKey,
  source,
  onChangePlan,
  onClearEditPlan,
  onCreatePlan,
  onRevisePlan,
  onSelectEditPlan,
  onSelectTab,
}: {
  readonly activeTab: PlansTabIndex;
  readonly data: PlansRouteData;
  readonly disabled: boolean;
  readonly editingPlan: Domain.Plan | null;
  readonly notice: string | null;
  readonly returnDateKey: Domain.DateKey | undefined;
  readonly source: PlansSource | undefined;
  readonly onChangePlan: (plan: Domain.Plan) => void;
  readonly onClearEditPlan: () => void;
  readonly onCreatePlan: (input: MealPlans.CreateMealPlanInput) => void;
  readonly onRevisePlan: (
    plan: Domain.Plan,
    input: MealPlans.CreateMealPlanInput
  ) => void;
  readonly onSelectEditPlan: (plan: Domain.Plan) => void;
  readonly onSelectTab: (index: number) => void;
}) {
  const selectedPlan = data.day.selectedPlan;
  const formError =
    notice === null || notice.startsWith("Plan ") ? undefined : notice;
  const toList = () => {
    onClearEditPlan();
    onSelectTab(0);
  };

  if (activeTab === 1) {
    return (
      <>
        <MealPlanForm
          action="create"
          backLabel="Plans"
          errorMessage={formError}
          initialPlan={null}
          isSubmitting={disabled}
          onBack={toList}
          onSubmit={onCreatePlan}
        />
        <LoadingOverlay message="Saving plan" visible={disabled} />
      </>
    );
  }

  if (activeTab === 2 && editingPlan !== null) {
    return (
      <>
        <MealPlanForm
          action="edit"
          backLabel="Plans"
          errorMessage={formError}
          initialPlan={editingPlan}
          isSubmitting={disabled}
          key={editingPlan.id}
          onBack={toList}
          onSubmit={(input) => {
            onRevisePlan(editingPlan, input);
          }}
        />
        <LoadingOverlay message="Saving plan" visible={disabled} />
      </>
    );
  }

  return (
    <View style={styles.screen}>
      <Page
        back={{
          label:
            source === "settings"
              ? "Settings"
              : dayBackLabel({ dateKey: data.dateKey }),
          onPress: () => {
            if (router.canGoBack()) {
              router.back();
              return;
            }

            if (source === "settings") {
              router.replace(
                returnDateKey === undefined
                  ? "/settings"
                  : {
                      pathname: "/settings",
                      params: { dateKey: returnDateKey },
                    }
              );
              return;
            }

            router.replace({
              pathname: "/days/[dateKey]",
              params: { dateKey: data.dateKey },
            });
          },
        }}
        subtitle={
          source === "settings"
            ? `Tap a plan to use it for ${dayBackLabel({ dateKey: data.dateKey })}.`
            : "Tap a plan to use it for this day."
        }
        title="Meal plans"
        titleAction={
          <TextAction
            disabled={disabled}
            icon={Plus}
            label="New plan"
            onPress={() => {
              onClearEditPlan();
              onSelectTab(1);
            }}
          />
        }
      >
        {notice === null ? null : (
          <Notice
            message={notice}
            tone={notice.startsWith("Plan ") ? "success" : "danger"}
          />
        )}
        <View style={styles.plans}>
          {[
            ...data.day.plans.filter((plan) => plan.id === selectedPlan.id),
            ...data.day.plans.filter((plan) => plan.id !== selectedPlan.id),
          ].map((plan) => {
            const isSelected = plan.id === selectedPlan.id;
            const energy = Reporting.getPlanNutrientTargetAmount({
              nutrientName: "energyKcal",
              plan,
            });
            const macros = planMacros.flatMap((macro) => {
              const target = Reporting.getPlanNutrientTarget({
                nutrientName: macro.nutrientName,
                plan,
              });

              return target === undefined
                ? []
                : [
                    {
                      ...macro,
                      amount: target.amount,
                      symbol: nutrientTargetLabels[target.semantics].symbol,
                    },
                  ];
            });

            return (
              <Pressable
                accessibilityHint={
                  isSelected ? undefined : "Uses this plan for the day"
                }
                accessibilityLabel={[
                  plan.name,
                  energy === undefined
                    ? null
                    : `${formatNumber({ maximumFractionDigits: 0, value: energy })} kilocalories`,
                  ...macros.map(
                    (macro) =>
                      `${macro.label} ${macro.symbol} ${formatNumber({ maximumFractionDigits: 0, value: macro.amount })} grams`
                  ),
                ]
                  .filter((part): part is string => part !== null)
                  .join(", ")}
                accessibilityRole="button"
                accessibilityState={{
                  disabled: disabled || isSelected,
                  selected: isSelected,
                }}
                disabled={disabled || isSelected}
                key={plan.id}
                onPress={() => {
                  onChangePlan(plan);
                }}
                style={({ pressed }) => [
                  styles.plan,
                  isSelected ? styles.planInUse : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View style={styles.planHeader}>
                  <View style={styles.planCopy}>
                    <Text style={styles.planName}>{plan.name}</Text>
                    {energy === undefined ? null : (
                      <Text style={styles.planEnergy}>
                        {formatNumber({
                          maximumFractionDigits: 0,
                          value: energy,
                        })}
                        <Text style={styles.planEnergyUnit}> kcal</Text>
                      </Text>
                    )}
                  </View>
                  <IconButton
                    accessibilityLabel={`Edit ${plan.name}`}
                    disabled={disabled}
                    icon={PenLine}
                    onPress={() => {
                      onSelectEditPlan(plan);
                      onSelectTab(2);
                    }}
                    style={styles.edit}
                    variant="ghost"
                  />
                </View>
                {Array.isReadonlyArrayNonEmpty(macros) ? (
                  <View style={styles.macros}>
                    <PortionStrip
                      segments={macros.map((macro) => ({
                        colorValue: macro.colorValue,
                        key: macro.nutrientName,
                        weight: macro.amount * macro.kcalPerGram,
                      }))}
                    />
                    <View style={styles.legend}>
                      {macros.map((macro) => (
                        <Text
                          key={macro.nutrientName}
                          style={styles.legendItem}
                        >
                          <Text style={{ color: macro.colorValue }}>
                            {macro.label}
                          </Text>
                          <Text style={styles.legendValue}>
                            {` ${formatNumber({ maximumFractionDigits: 0, value: macro.amount })} g`}
                          </Text>
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </Page>

      <LoadingOverlay message="Saving plan" visible={disabled} />
    </View>
  );
}

const planMacros = [
  {
    colorValue: color.protein,
    kcalPerGram: 4,
    label: "Protein",
    nutrientName: "proteinGrams",
  },
  {
    colorValue: color.carbs,
    kcalPerGram: 4,
    label: "Carbs",
    nutrientName: "carbsGrams",
  },
  {
    colorValue: color.fat,
    kcalPerGram: 9,
    label: "Fat",
    nutrientName: "fatGrams",
  },
] as const satisfies readonly {
  readonly colorValue: string;
  readonly kcalPerGram: number;
  readonly label: string;
  readonly nutrientName: Reporting.NutrientName;
}[];

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  plans: {
    gap: spacing.md,
  },
  plan: {
    gap: spacing.lg,
    borderWidth: 1.5,
    borderColor: color.transparent,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg + spacing.xs,
    backgroundColor: color.surface,
  },
  planInUse: {
    borderColor: color.accent,
  },
  pressed: {
    opacity: 0.72,
  },
  planHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  planCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
    paddingTop: spacing.xs,
  },
  planName: {
    ...textStyle.bodyStrong,
  },
  planEnergy: {
    ...textStyle.title2,
    fontVariant: ["tabular-nums"],
  },
  planEnergyUnit: {
    ...textStyle.small,
  },
  edit: {
    marginRight: -spacing.sm,
  },
  macros: {
    gap: spacing.md,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
    rowGap: spacing.xxs,
  },
  legendItem: {
    ...textStyle.small,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  legendValue: {
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
});
