import { MealPlanForm } from "@/components/nutrition/meal-plan-form";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  EditPlanEvents,
  EditPlanMachine,
  EditPlanStates,
} from "@/machines/edit-plan-machine";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { router } from "expo-router";

const EditRouteParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
  planId: Domain.PlanId,
});

export default function EditPlanScreen() {
  const routeParams = useSchemaLocalSearchParams(EditRouteParams).pipe(
    Option.match({
      onNone: () => ({
        _tag: "Invalid" as const,
      }),
      onSome: (params) => ({
        _tag: "Valid" as const,
        dateKey: params.dateKey,
        planId: params.planId,
      }),
    })
  );
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(EditPlanMachine, { routeParams })
  );
  const failed = EditPlanStates.get(snapshot, "Screen.Failed");
  const backLabel =
    routeParams._tag === "Valid" && routeParams.dateKey !== undefined
      ? dayBackLabel({ dateKey: routeParams.dateKey })
      : "Today";

  if (Option.isSome(failed)) {
    return (
      <Page
        back={{
          label: "Today",
          onPress: () => {
            router.replace("/");
          },
        }}
        title="Edit plan"
      >
        <Notice
          message={failed.value.message}
          title="Plan unavailable"
          tone="danger"
        />
      </Page>
    );
  }

  return Option.match(EditPlanStates.get(snapshot, "Screen.Form"), {
    onNone: () => (
      <Page title="Edit plan">
        <LoadingView message="Loading plan" />
      </Page>
    ),
    onSome: ({ plan }) => (
      <MealPlanForm
        action="edit"
        backLabel={backLabel}
        errorMessage={Option.match(
          EditPlanStates.get(snapshot, "Screen.Form.Ready"),
          {
            onNone: () => undefined,
            onSome: ({ errorMessage }) => errorMessage,
          }
        )}
        initialPlan={plan}
        isSubmitting={EditPlanStates.matches(
          snapshot,
          "Screen.Form.Submitting"
        )}
        onBack={() => {
          send(EditPlanEvents.Back());
        }}
        onSubmit={(input) => {
          send(EditPlanEvents.Submit({ input }));
        }}
      />
    ),
  });
}
