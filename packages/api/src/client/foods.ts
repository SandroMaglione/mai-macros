import { Foods, FoodsInputSchemas } from "@mai/nutrition/services/foods";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { SetNutritionCorrectionsInput } from "../rpc/foods.ts";
import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteFoodsLayer = Layer.effect(
  Foods,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return Foods.of({
      deleteUnused: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.deleteUnused,
            input,
            send: () => client["Foods.deleteUnused"](input),
          })
        ),
      setNutritionCorrections: ({ input }) =>
        remote(
          sendValid({
            schema: SetNutritionCorrectionsInput,
            input,
            send: () => client["Foods.setNutritionCorrections"](input),
          })
        ),
      list: () => remote(client["Foods.list"]()),
      get: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.get,
            input,
            send: () => client["Foods.get"](input),
          })
        ),
      getMany: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.getMany,
            input,
            send: () => client["Foods.getMany"](input),
          })
        ),
      inspectEdit: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.inspectEdit,
            input,
            send: () => client["Foods.inspectEdit"](input),
          })
        ),
      create: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.create,
            input,
            send: () => client["Foods.create"](input),
          })
        ),
      copy: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.copy,
            input,
            send: () => client["Foods.copy"](input),
          })
        ),
      previewFoodDetailsEdit: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.previewFoodDetailsEdit,
            input,
            send: () => client["Foods.previewFoodDetailsEdit"](input),
          })
        ),
      editFoodDetails: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.editFoodDetails,
            input,
            send: () => client["Foods.editFoodDetails"](input),
          })
        ),
      previewFoodMassVolumeConversionEdit: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.previewFoodMassVolumeConversionEdit,
            input,
            send: () =>
              client["Foods.previewFoodMassVolumeConversionEdit"](input),
          })
        ),
      setFoodMassVolumeConversion: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.setFoodMassVolumeConversion,
            input,
            send: () => client["Foods.setFoodMassVolumeConversion"](input),
          })
        ),
      addFoodPortion: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.addFoodPortion,
            input,
            send: () => client["Foods.addFoodPortion"](input),
          })
        ),
      previewFoodPortionEdit: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.previewFoodPortionEdit,
            input,
            send: () => client["Foods.previewFoodPortionEdit"](input),
          })
        ),
      editFoodPortionEverywhere: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.editFoodPortionEverywhere,
            input,
            send: () => client["Foods.editFoodPortionEverywhere"](input),
          })
        ),
      removeUnusedFoodPortion: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.removeUnusedFoodPortion,
            input,
            send: () => client["Foods.removeUnusedFoodPortion"](input),
          })
        ),
      addFoodPrice: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.addFoodPrice,
            input,
            send: () => client["Foods.addFoodPrice"](input),
          })
        ),
      editFoodPrice: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.editFoodPrice,
            input,
            send: () => client["Foods.editFoodPrice"](input),
          })
        ),
      removeFoodPrice: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.removeFoodPrice,
            input,
            send: () => client["Foods.removeFoodPrice"](input),
          })
        ),
      selectCurrentFoodPrice: ({ input }) =>
        remote(
          sendValid({
            schema: FoodsInputSchemas.selectCurrentFoodPrice,
            input,
            send: () => client["Foods.selectCurrentFoodPrice"](input),
          })
        ),
    });
  })
);
