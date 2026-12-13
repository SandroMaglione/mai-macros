import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteMealEntriesLayer = Layer.effect(
  MealEntries,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return MealEntries.of({
      createOneOff: ({ input }) =>
        remote(client["MealEntries.createOneOff"](input)),
      reviseOneOff: ({ input }) =>
        remote(client["MealEntries.reviseOneOff"](input)),
      listOneOffHistory: () =>
        remote(client["MealEntries.listOneOffHistory"]()),
      listForDay: ({ input }) =>
        remote(client["MealEntries.listForDay"](input)),
      listFoodUsage: () => remote(client["MealEntries.listFoodUsage"]()),
      create: ({ input }) => remote(client["MealEntries.create"](input)),
      revise: ({ input }) => remote(client["MealEntries.revise"](input)),
      copyToMeal: ({ input }) =>
        remote(client["MealEntries.copyToMeal"](input)),
      listRepeatSuggestions: ({ input }) =>
        remote(client["MealEntries.listRepeatSuggestions"](input)),
      delete: ({ input }) => remote(client["MealEntries.delete"](input)),
    });
  })
);
