import { MealPlanForm } from "@/components/nutrition/meal-plan-form";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  NewPlanEvents,
  NewPlanMachine,
  NewPlanSource,
  NewPlanStates,
} from "@/machines/new-plan-machine";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { router } from "expo-router";

const SearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
  returnDateKey: Schema.optionalKey(Domain.DateKey),
  source: Schema.optionalKey(NewPlanSource),
});

export default function NewPlanScreen() {
  const search = useSchemaLocalSearchParams(SearchParams).pipe(
    Option.match({
      onNone: () => ({
        _tag: "Invalid" as const,
      }),
      onSome: (params) => ({ _tag: "Valid" as const, ...params }),
    })
  );
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(NewPlanMachine, { search })
  );
  const failed = NewPlanStates.get(snapshot, "Screen.Failed");
  const backLabel =
    search._tag === "Valid" && search.source === "settings"
      ? "Settings"
      : search._tag === "Valid" && search.dateKey !== undefined
        ? dayBackLabel({ dateKey: search.dateKey })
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
        title="New plan"
      >
        <Notice
          message={failed.value.message}
          title="Plans unavailable"
          tone="danger"
        />
      </Page>
    );
  }

  return Option.match(NewPlanStates.get(snapshot, "Screen.Form"), {
    onNone: () => (
      <Page title="New plan">
        <LoadingView message="Loading plans" />
      </Page>
    ),
    onSome: ({ hasExistingPlan }) => (
      <MealPlanForm
        action="create"
        backLabel={backLabel}
        canNavigateBack={
          hasExistingPlan || snapshot.value.source === "settings"
        }
        errorMessage={Option.match(
          NewPlanStates.get(snapshot, "Screen.Form.Ready"),
          {
            onNone: () => undefined,
            onSome: ({ errorMessage }) => errorMessage,
          }
        )}
        initialPlan={null}
        isSubmitting={NewPlanStates.matches(snapshot, "Screen.Form.Submitting")}
        onBack={() => {
          send(NewPlanEvents.Back());
        }}
        onSubmit={(input) => {
          send(NewPlanEvents.Submit({ input }));
        }}
      />
    ),
  });
}
