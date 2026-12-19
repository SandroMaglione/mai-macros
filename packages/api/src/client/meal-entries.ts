import {
  MealEntries,
  MealEntriesInputSchemas,
} from "@mai/nutrition/services/meal-entries";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteMealEntriesLayer = Layer.effect(
  MealEntries,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return MealEntries.of({
      createOneOff: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.createOneOff,
            input,
            send: () => client["MealEntries.createOneOff"](input),
          })
        ),
      reviseOneOff: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.reviseOneOff,
            input,
            send: () => client["MealEntries.reviseOneOff"](input),
          })
        ),
      listOneOffHistory: () =>
        remote(client["MealEntries.listOneOffHistory"]()),
      listForDay: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.listForDay,
            input,
            send: () => client["MealEntries.listForDay"](input),
          })
        ),
      listFoodUsage: () => remote(client["MealEntries.listFoodUsage"]()),
      create: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.create,
            input,
            send: () => client["MealEntries.create"](input),
          })
        ),
      revise: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.revise,
            input,
            send: () => client["MealEntries.revise"](input),
          })
        ),
      copyToMeal: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.copyToMeal,
            input,
            send: () => client["MealEntries.copyToMeal"](input),
          })
        ),
      listRepeatSuggestions: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.listRepeatSuggestions,
            input,
            send: () => client["MealEntries.listRepeatSuggestions"](input),
          })
        ),
      setEatenAt: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.setEatenAt,
            input,
            send: () => client["MealEntries.setEatenAt"](input),
          })
        ),
      delete: ({ input }) =>
        remote(
          sendValid({
            schema: MealEntriesInputSchemas.delete,
            input,
            send: () => client["MealEntries.delete"](input),
          })
        ),
    });
  })
);
