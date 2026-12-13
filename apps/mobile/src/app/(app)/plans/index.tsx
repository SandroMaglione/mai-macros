import { MealPlanForm } from "@/components/nutrition/meal-plan-form";
import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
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
import { color } from "@/theme/tokens";
import { Domain, Reporting, type MealPlans } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { ClipboardList, Plus } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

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
        <View>
          {data.day.plans.map((plan, index) => {
            const isSelected = plan.id === selectedPlan.id;
            const summary = {
              energy: `${_planTarget({ nutrientName: "energyKcal", plan })} kcal`,
              macros: `Protein ${_planTarget({ nutrientName: "proteinGrams", plan })} g · Carbs ${_planTarget({ nutrientName: "carbsGrams", plan })} g · Fat ${_planTarget({ nutrientName: "fatGrams", plan })} g`,
            };

            return (
              <ListRow
                accessibilityHint={
                  isSelected ? undefined : "Uses this plan for the day"
                }
                accessibilityLabel={`${plan.name}, ${summary.energy}${isSelected ? ", in use" : ""}`}
                detail={summary.energy}
                disabled={disabled || isSelected}
                divider={index > 0}
                key={plan.id}
                leading={
                  <IconTile
                    icon={ClipboardList}
                    tone={isSelected ? "ok" : "neutral"}
                  />
                }
                meta={
                  isSelected ? `In use · ${summary.macros}` : summary.macros
                }
                onPress={
                  isSelected
                    ? undefined
                    : () => {
                        onChangePlan(plan);
                      }
                }
                title={plan.name}
                trailing={
                  <TextAction
                    accessibilityLabel={`Edit ${plan.name}`}
                    disabled={disabled}
                    label="Edit"
                    onPress={() => {
                      onSelectEditPlan(plan);
                      onSelectTab(2);
                    }}
                    tone="accent"
                  />
                }
              />
            );
          })}
        </View>
      </Page>

      <LoadingOverlay message="Saving plan" visible={disabled} />
    </View>
  );
}

function _planTarget({
  nutrientName,
  plan,
}: {
  readonly nutrientName: Reporting.NutrientName;
  readonly plan: Domain.Plan;
}) {
  return Option.match(
    Option.fromNullishOr(
      Reporting.getPlanNutrientTarget({ nutrientName, plan })
    ),
    {
      onNone: () => "–",
      onSome: ({ amount, semantics }) =>
        `${nutrientTargetLabels[semantics].symbol} ${formatNumber({ maximumFractionDigits: 0, value: amount })}`,
    }
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
});
