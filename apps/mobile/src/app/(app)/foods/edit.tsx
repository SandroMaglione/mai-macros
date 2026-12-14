import {
  FoodSearchField,
  FoodSearchResults,
} from "@/components/nutrition/food-search";
import { LoadingView } from "@/components/ui/loading-view";
import { RetryNotice } from "@/components/ui/notice";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { useMachine } from "@/hooks/use-machine";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  ManageFoodsLoaderEvents,
  ManageFoodsLoaderMachine,
  ManageFoodsMachine,
  type ManageFoodsData,
} from "@/machines/manage-foods-machine";
import { spacing } from "@/theme/tokens";
import { FoodSearchMachine } from "@mai/machines";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, View } from "react-native";

const ManageFoodsSearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function ManageFoodsRoute() {
  const search = useSchemaLocalSearchParams(ManageFoodsSearchParams);
  const dateKey = Option.flatMap(search, ({ dateKey }) =>
    Option.fromNullishOr(dateKey)
  );

  return (
    <Redirect
      href={
        Option.isSome(dateKey)
          ? { pathname: "/foods", params: { dateKey: dateKey.value } }
          : "/foods"
      }
    />
  );
}

export function ManageFoodsPanelLoader({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey | undefined;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(ManageFoodsLoaderMachine, { dateKey })
  );
  useFocusEffect(
    useCallback(() => {
      send(ManageFoodsLoaderEvents.Refresh());
    }, [send])
  );
  const state = snapshot.state;

  if (state.path === "Loading") {
    return <LoadingView message="Loading foods" />;
  }

  if (state.path === "Failed") {
    return (
      <View style={styles.gutter}>
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(ManageFoodsLoaderEvents.Retry());
          }}
          title="Food library unavailable"
        />
      </View>
    );
  }

  return <ManageFoodsPanel data={state.value.data} />;
}

function ManageFoodsPanel({ data }: { readonly data: ManageFoodsData }) {
  const [snapshot, , machine] = useMachine(() =>
    MachineAtoms.make(ManageFoodsMachine, data)
  );
  const { foodUsage } = snapshot.value;
  const foodSearch = machine.child(FoodSearchMachine.FoodSearchChild);

  return (
    <View style={styles.root}>
      <View style={styles.gutter}>
        <FoodSearchField disabled={false} foodSearch={foodSearch} />
      </View>
      <FoodSearchResults
        disabled={false}
        emptyFoodsText="No foods yet. Add one with New food, or ask your agent."
        emptySearchText="No match. Add it with New food, or ask your agent."
        foodSearch={foodSearch}
        getSecondaryLabel={(food) =>
          foodUsage.some((usage) => usage.foodId === food.id)
            ? undefined
            : "Not used yet"
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    gap: spacing.sm,
  },
  gutter: {
    paddingHorizontal: spacing.gutter,
  },
});
