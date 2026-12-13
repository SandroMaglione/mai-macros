import {
  NutritionViews,
  NutritionViewsInputSchemas,
} from "@mai/nutrition/services/nutrition-views";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteNutritionViewsLayer = Layer.effect(
  NutritionViews,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return NutritionViews.of({
      day: ({ input }) =>
        remote(
          sendValid({
            schema: NutritionViewsInputSchemas.day,
            input,
            send: () => client["NutritionViews.day"](input),
          })
        ),
      mealLogging: ({ input }) =>
        remote(
          sendValid({
            schema: NutritionViewsInputSchemas.mealLogging,
            input,
            send: () => client["NutritionViews.mealLogging"](input),
          })
        ),
    });
  })
);
