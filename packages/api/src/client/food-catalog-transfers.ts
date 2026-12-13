import { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteFoodCatalogTransfersLayer = Layer.effect(
  FoodCatalogTransfers,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return FoodCatalogTransfers.of({
      exportToJson: () => remote(client["FoodCatalogTransfers.exportToJson"]()),
      importSelectedFromJson: ({ input }) =>
        remote(client["FoodCatalogTransfers.importSelectedFromJson"](input)),
      previewImportFromJson: ({ input }) =>
        remote(client["FoodCatalogTransfers.previewImportFromJson"](input)),
    });
  })
);
