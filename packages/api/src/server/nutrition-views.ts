import { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import { Effect } from "effect";

import { NutritionViewsRpcs } from "../rpc/nutrition-views.ts";

export const NutritionViewsHandlers = NutritionViewsRpcs.toLayer(
  Effect.gen(function* () {
    const views = yield* NutritionViews;
    return NutritionViewsRpcs.of({
      "NutritionViews.day": (input) => views.day({ input }),
      "NutritionViews.mealLogging": (input) => views.mealLogging({ input }),
    });
  })
);
