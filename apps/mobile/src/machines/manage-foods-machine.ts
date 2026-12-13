import { FoodSearchMachine } from "@mai/machines";
import { Domain, Foods, MealEntries } from "@mai/nutrition";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema } from "effect";

import { reloadOnDataChange } from "./services/data-changes.ts";
import { Navigation } from "./services/navigation.ts";

const MealFoodUsage = Schema.Struct({
  foodId: Domain.FoodId,
  latestQuantity: Domain.LoggedFoodQuantity,
  latestUsedAt: Schema.DateTimeUtc,
  meals: Schema.Array(
    Schema.Struct({
      latestQuantity: Domain.LoggedFoodQuantity,
      latestUsedAt: Schema.DateTimeUtc,
      mealId: Domain.MealId,
    })
  ),
});

export const ManageFoodsData = Schema.Struct({
  dateKey: Schema.UndefinedOr(Domain.DateKey),
  foods: Schema.Array(Domain.Food),
  foodUsage: Schema.Array(MealFoodUsage),
});

export type ManageFoodsData = typeof ManageFoodsData.Type;

const _loadFoods = Effect.gen(function* () {
  const foods = yield* Foods.Foods;
  const mealEntries = yield* MealEntries.MealEntries;

  return yield* Effect.all(
    { foods: foods.list(), foodUsage: mealEntries.listFoodUsage() },
    { concurrency: "unbounded" }
  );
});

export const ManageFoodsStates = Machine.state({
  fields: {
    dateKey: Schema.UndefinedOr(Domain.DateKey),
    foodUsage: Schema.Array(MealFoodUsage),
  },
  states: {
    Searching: {
      fields: { foods: Schema.Array(Domain.Food) },
      states: {
        Idle: {},
        OpeningFood: { fields: { foodId: Domain.FoodId } },
      },
    },
  },
});

export const ManageFoodsMachine = Machine.make({
  id: "ManageFoods",
  root: ManageFoodsStates,
  events: FoodSearchMachine.FoodSearchParentEvents,
  input: ManageFoodsData,
  children: { foodSearch: FoodSearchMachine.FoodSearchChild },
  streams: { reloadFoods: reloadOnDataChange(_loadFoods) },
  effects: {
    openFood: ({
      dateKey,
      foodId,
    }: {
      readonly dateKey: Domain.DateKey | undefined;
      readonly foodId: Domain.FoodId;
    }) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;

        yield* navigation.push({
          pathname: "/foods/[id]",
          params: {
            id: foodId,
            ...(dateKey === undefined ? {} : { dateKey }),
          },
        });
      }),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    foodUsage: input.foodUsage,
  }),
  initial: {
    target: "Searching",
    data: ({ input }) => ({ foods: input.foods }),
  },
  states: {
    Searching: {
      initial: { target: "Searching.Idle" },
      invoke: [
        {
          src: "foodSearch",
          input: ({ root, state }) => ({
            foods: state.foods,
            macroOrder: null,
            usedFoodIds: root.foodUsage.map((usage) => usage.foodId),
          }),
        },
        {
          src: "reloadFoods",
          onElement: {
            branches: [{ update: "root" }],
            resolve: ({ element, root, select }, enqueue) => {
              enqueue.sendTo(
                FoodSearchMachine.FoodSearchChild,
                FoodSearchMachine.FoodSearchEvents.ChangeFoods({
                  foods: element.foods,
                })
              );
              return select.update({
                root: { ...root, foodUsage: element.foodUsage },
              });
            },
          },
          onDone: { stay: true },
        },
      ],
      on: {
        FoodSearchSelected: {
          branches: [{ target: "Searching.OpeningFood" }, { decline: true }],
          resolve: ({ event, select }, enqueue) => {
            if (event.food === null) {
              return select.decline();
            }

            enqueue.sendTo(
              FoodSearchMachine.FoodSearchChild,
              FoodSearchMachine.FoodSearchEvents.ClearSelectedFood()
            );

            return select.target("Searching.OpeningFood", {
              data: { foodId: event.food.id },
            });
          },
        },
      },
      states: {
        Idle: {},
        OpeningFood: {
          invoke: {
            src: "openFood",
            input: ({ root, state }) => ({
              dateKey: root.dateKey,
              foodId: state.foodId,
            }),
            onDone: { target: "Searching.Idle" },
          },
        },
      },
    },
  },
});

export const ManageFoodsLoaderStates = Machine.state({
  fields: { dateKey: Schema.UndefinedOr(Domain.DateKey) },
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: ManageFoodsData } },
  },
});

export const ManageFoodsLoaderEvents = Machine.events({
  Refresh: {},
  Retry: {},
});

export const ManageFoodsLoaderMachine = Machine.make({
  id: "ManageFoodsLoader",
  root: ManageFoodsLoaderStates,
  events: ManageFoodsLoaderEvents,
  input: Schema.Struct({ dateKey: Schema.UndefinedOr(Domain.DateKey) }),
  effects: {
    load: (dateKey: Domain.DateKey | undefined) =>
      _loadFoods.pipe(Effect.map((loaded) => ({ dateKey, ...loaded }))),
  },
}).handle({
  root: ({ input }) => ({ dateKey: input.dateKey }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "load",
        input: ({ root }) => root.dateKey,
        onDone: {
          target: "Ready",
          data: ({ output }) => ({ data: output }),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({
            message: remoteFailureMessage({
              error,
              fallback: "Could not load foods. Please try again.",
            }),
          }),
        },
      },
    },
    Failed: {
      on: {
        Refresh: { target: "Loading" },
        Retry: { target: "Loading" },
      },
    },
    Ready: {
      on: { Refresh: { target: "Loading" } },
    },
  },
});
