import { NutritionStoreError } from "@mai/nutrition/services/store";
import { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteNutritionViewsLayer = Layer.effect(
  NutritionViews,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return NutritionViews.of({
      day: ({ input }) => remote(client["NutritionViews.day"](input)),
      mealLogging: ({ input }) =>
        remote(client["NutritionViews.mealLogging"](input)),
    });
  })
);
