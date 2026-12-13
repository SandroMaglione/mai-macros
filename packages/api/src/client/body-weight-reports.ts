import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteBodyWeightReportsLayer = Layer.effect(
  BodyWeightReports,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return BodyWeightReports.of({
      getRange: ({ input }) =>
        remote(client["BodyWeightReports.getRange"](input)),
    });
  })
);
