import { Foods } from "@mai/nutrition/services/foods";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteFoodsLayer = Layer.effect(
  Foods,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return Foods.of({
      deleteUnused: ({ input }) => remote(client["Foods.deleteUnused"](input)),
      setNutritionCorrections: ({ input }) =>
        remote(client["Foods.setNutritionCorrections"](input)),
      list: () => remote(client["Foods.list"]()),
      get: ({ input }) => remote(client["Foods.get"](input)),
      getMany: ({ input }) => remote(client["Foods.getMany"](input)),
      inspectEdit: ({ input }) => remote(client["Foods.inspectEdit"](input)),
      create: ({ input }) => remote(client["Foods.create"](input)),
      copy: ({ input }) => remote(client["Foods.copy"](input)),
      previewFoodDetailsEdit: ({ input }) =>
        remote(client["Foods.previewFoodDetailsEdit"](input)),
      editFoodDetails: ({ input }) =>
        remote(client["Foods.editFoodDetails"](input)),
      previewFoodMassVolumeConversionEdit: ({ input }) =>
        remote(client["Foods.previewFoodMassVolumeConversionEdit"](input)),
      setFoodMassVolumeConversion: ({ input }) =>
        remote(client["Foods.setFoodMassVolumeConversion"](input)),
      addFoodPortion: ({ input }) =>
        remote(client["Foods.addFoodPortion"](input)),
      previewFoodPortionEdit: ({ input }) =>
        remote(client["Foods.previewFoodPortionEdit"](input)),
      editFoodPortionEverywhere: ({ input }) =>
        remote(client["Foods.editFoodPortionEverywhere"](input)),
      removeUnusedFoodPortion: ({ input }) =>
        remote(client["Foods.removeUnusedFoodPortion"](input)),
      addFoodPrice: ({ input }) => remote(client["Foods.addFoodPrice"](input)),
      editFoodPrice: ({ input }) =>
        remote(client["Foods.editFoodPrice"](input)),
      removeFoodPrice: ({ input }) =>
        remote(client["Foods.removeFoodPrice"](input)),
      selectCurrentFoodPrice: ({ input }) =>
        remote(client["Foods.selectCurrentFoodPrice"](input)),
    });
  })
);
