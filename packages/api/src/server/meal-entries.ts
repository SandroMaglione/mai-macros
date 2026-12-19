import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { Effect } from "effect";

import { MealEntriesRpcs } from "../rpc/meal-entries.ts";

export const MealEntriesHandlers = MealEntriesRpcs.toLayer(
  Effect.gen(function* () {
    const mealEntries = yield* MealEntries;
    return MealEntriesRpcs.of({
      "MealEntries.createOneOff": (input) =>
        mealEntries.createOneOff({ input }),
      "MealEntries.reviseOneOff": (input) =>
        mealEntries.reviseOneOff({ input }),
      "MealEntries.listOneOffHistory": () => mealEntries.listOneOffHistory(),
      "MealEntries.listForDay": (input) => mealEntries.listForDay({ input }),
      "MealEntries.listFoodUsage": () => mealEntries.listFoodUsage(),
      "MealEntries.create": (input) => mealEntries.create({ input }),
      "MealEntries.revise": (input) => mealEntries.revise({ input }),
      "MealEntries.copyToMeal": (input) => mealEntries.copyToMeal({ input }),
      "MealEntries.listRepeatSuggestions": (input) =>
        mealEntries.listRepeatSuggestions({ input }),
      "MealEntries.setEatenAt": (input) => mealEntries.setEatenAt({ input }),
      "MealEntries.delete": (input) => mealEntries.delete({ input }),
    });
  })
);
