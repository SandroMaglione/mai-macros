import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { Effect } from "effect";

import { NutritionReportsRpcs } from "../rpc/nutrition-reports.ts";

export const NutritionReportsHandlers = NutritionReportsRpcs.toLayer(
  Effect.gen(function* () {
    const nutritionReports = yield* NutritionReports;
    return NutritionReportsRpcs.of({
      "NutritionReports.getRange": (input) =>
        nutritionReports.getRange({ input }),
    });
  })
);
