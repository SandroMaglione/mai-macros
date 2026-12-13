import { Foods } from "@mai/nutrition/services/foods";
import { Effect } from "effect";

import { FoodsRpcs } from "../rpc/foods.ts";

export const FoodsHandlers = FoodsRpcs.toLayer(
  Effect.gen(function* () {
    const foods = yield* Foods;
    return FoodsRpcs.of({
      "Foods.deleteUnused": (input) => foods.deleteUnused({ input }),
      "Foods.setNutritionCorrections": (input) =>
        foods.setNutritionCorrections({ input }),
      "Foods.list": () => foods.list(),
      "Foods.get": (input) => foods.get({ input }),
      "Foods.getMany": (input) => foods.getMany({ input }),
      "Foods.inspectEdit": (input) => foods.inspectEdit({ input }),
      "Foods.create": (input) => foods.create({ input }),
      "Foods.copy": (input) => foods.copy({ input }),
      "Foods.previewFoodDetailsEdit": (input) =>
        foods.previewFoodDetailsEdit({ input }),
      "Foods.editFoodDetails": (input) => foods.editFoodDetails({ input }),
      "Foods.previewFoodMassVolumeConversionEdit": (input) =>
        foods.previewFoodMassVolumeConversionEdit({ input }),
      "Foods.setFoodMassVolumeConversion": (input) =>
        foods.setFoodMassVolumeConversion({ input }),
      "Foods.addFoodPortion": (input) => foods.addFoodPortion({ input }),
      "Foods.previewFoodPortionEdit": (input) =>
        foods.previewFoodPortionEdit({ input }),
      "Foods.editFoodPortionEverywhere": (input) =>
        foods.editFoodPortionEverywhere({ input }),
      "Foods.removeUnusedFoodPortion": (input) =>
        foods.removeUnusedFoodPortion({ input }),
      "Foods.addFoodPrice": (input) => foods.addFoodPrice({ input }),
      "Foods.editFoodPrice": (input) => foods.editFoodPrice({ input }),
      "Foods.removeFoodPrice": (input) => foods.removeFoodPrice({ input }),
      "Foods.selectCurrentFoodPrice": (input) =>
        foods.selectCurrentFoodPrice({ input }),
    });
  })
);
