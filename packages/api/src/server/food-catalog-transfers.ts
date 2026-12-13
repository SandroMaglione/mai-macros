import { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import { Effect } from "effect";

import { FoodCatalogTransfersRpcs } from "../rpc/food-catalog-transfers.ts";

export const FoodCatalogTransfersHandlers = FoodCatalogTransfersRpcs.toLayer(
  Effect.gen(function* () {
    const foodCatalogTransfers = yield* FoodCatalogTransfers;
    return FoodCatalogTransfersRpcs.of({
      "FoodCatalogTransfers.exportToJson": () =>
        foodCatalogTransfers.exportToJson(),
      "FoodCatalogTransfers.importSelectedFromJson": (input) =>
        foodCatalogTransfers.importSelectedFromJson({ input }),
      "FoodCatalogTransfers.previewImportFromJson": (input) =>
        foodCatalogTransfers.previewImportFromJson({ input }),
    });
  })
);
