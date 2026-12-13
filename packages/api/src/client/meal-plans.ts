import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteMealPlansLayer = Layer.effect(
  MealPlans,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return MealPlans.of({
      list: () => remote(client["MealPlans.list"]()),
      get: ({ input }) => remote(client["MealPlans.get"](input)),
      create: ({ input }) => remote(client["MealPlans.create"](input)),
      revise: ({ input }) => remote(client["MealPlans.revise"](input)),
      setActive: ({ input }) => remote(client["MealPlans.setActive"](input)),
    });
  })
);
