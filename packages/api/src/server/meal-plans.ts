import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect } from "effect";

import { MealPlansRpcs } from "../rpc/meal-plans.ts";

export const MealPlansHandlers = MealPlansRpcs.toLayer(
  Effect.gen(function* () {
    const mealPlans = yield* MealPlans;
    return MealPlansRpcs.of({
      "MealPlans.list": () => mealPlans.list(),
      "MealPlans.get": (input) => mealPlans.get({ input }),
      "MealPlans.create": (input) => mealPlans.create({ input }),
      "MealPlans.revise": (input) => mealPlans.revise({ input }),
      "MealPlans.setActive": (input) => mealPlans.setActive({ input }),
    });
  })
);
