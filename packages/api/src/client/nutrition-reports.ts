import {
  NutritionReports,
  NutritionReportsInputSchemas,
} from "@mai/nutrition/services/nutrition-reports";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteNutritionReportsLayer = Layer.effect(
  NutritionReports,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return NutritionReports.of({
      getRange: ({ input }) =>
        remote(
          sendValid({
            schema: NutritionReportsInputSchemas.getRange,
            input,
            send: () => client["NutritionReports.getRange"](input),
          })
        ),
    });
  })
);
