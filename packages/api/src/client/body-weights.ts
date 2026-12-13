import {
  BodyWeights,
  BodyWeightsInputSchemas,
} from "@mai/nutrition/services/body-weights";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteBodyWeightsLayer = Layer.effect(
  BodyWeights,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return BodyWeights.of({
      findByDate: ({ input }) =>
        remote(
          sendValid({
            schema: BodyWeightsInputSchemas.findByDate,
            input,
            send: () => client["BodyWeights.findByDate"](input),
          })
        ),
      list: () => remote(client["BodyWeights.list"]()),
      listRange: ({ input }) =>
        remote(
          sendValid({
            schema: BodyWeightsInputSchemas.listRange,
            input,
            send: () => client["BodyWeights.listRange"](input),
          })
        ),
      save: ({ input }) =>
        remote(
          sendValid({
            schema: BodyWeightsInputSchemas.save,
            input,
            send: () => client["BodyWeights.save"](input),
          })
        ),
      importBatch: ({ input }) =>
        remote(
          sendValid({
            schema: BodyWeightsInputSchemas.importBatch,
            input,
            send: () => client["BodyWeights.importBatch"](input),
          })
        ),
      delete: ({ input }) =>
        remote(
          sendValid({
            schema: BodyWeightsInputSchemas.delete,
            input,
            send: () => client["BodyWeights.delete"](input),
          })
        ),
    });
  })
);
