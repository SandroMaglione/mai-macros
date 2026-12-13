import {
  MealPlans,
  MealPlansInputSchemas,
} from "@mai/nutrition/services/meal-plans";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteMealPlansLayer = Layer.effect(
  MealPlans,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return MealPlans.of({
      list: () => remote(client["MealPlans.list"]()),
      get: ({ input }) =>
        remote(
          sendValid({
            schema: MealPlansInputSchemas.get,
            input,
            send: () => client["MealPlans.get"](input),
          })
        ),
      create: ({ input }) =>
        remote(
          sendValid({
            schema: MealPlansInputSchemas.create,
            input,
            send: () => client["MealPlans.create"](input),
          })
        ),
      revise: ({ input }) =>
        remote(
          sendValid({
            schema: MealPlansInputSchemas.revise,
            input,
            send: () => client["MealPlans.revise"](input),
          })
        ),
      setActive: ({ input }) =>
        remote(
          sendValid({
            schema: MealPlansInputSchemas.setActive,
            input,
            send: () => client["MealPlans.setActive"](input),
          })
        ),
    });
  })
);
