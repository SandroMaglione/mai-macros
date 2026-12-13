import { FoodSearchMachine } from "@mai/machines";
import { Domain, MealEntries } from "@mai/nutrition";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, Duration, Effect, Match, Order, Schema } from "effect";

import * as FoodMeasurements from "../lib/food-measurements.ts";
import { formatLoggedFoodQuantity } from "../lib/format.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";
import { Navigation } from "./services/navigation.ts";

const MealFoodUsage = Schema.Struct({
  foodId: Domain.FoodId,
  latestQuantity: Domain.LoggedFoodQuantity,
  latestUsedAt: Schema.DateTimeUtcFromMillis,
  meals: Schema.Array(
    Schema.Struct({
      latestQuantity: Domain.LoggedFoodQuantity,
      latestQuantityAccuracy: Domain.QuantityAccuracy,
      latestUsedAt: Schema.DateTimeUtcFromMillis,
      mealId: Domain.MealId,
    })
  ),
});

const MealContents = Schema.Struct({
  foodUsage: Schema.Array(MealFoodUsage),
  foods: Schema.Array(Domain.Food),
  mealEntries: Schema.Array(Domain.MealEntry),
});

export const MealData = Schema.Struct({
  ...MealContents.fields,
  dateKey: Domain.DateKey,
  initialFoodId: Schema.NullOr(Domain.FoodId),
  meal: Domain.MealId,
  mealLabel: Schema.NonEmptyString,
});

export type MealData = typeof MealData.Type;

const MealRoute = Schema.Struct({
  dateKey: Domain.DateKey,
  foodId: Schema.NullOr(Domain.FoodId),
  meal: Domain.MealId,
});

export function findFoodUsage({
  foodId,
  foodUsage,
}: {
  readonly foodId: Domain.FoodId;
  readonly foodUsage: readonly MealEntries.MealFoodUsage[];
}) {
  return foodUsage.find((usage) => usage.foodId === foodId);
}

export function findMealFoodUsage({
  foodId,
  foodUsage,
  meal,
}: {
  readonly foodId: Domain.FoodId;
  readonly foodUsage: readonly MealEntries.MealFoodUsage[];
  readonly meal: Domain.MealId;
}) {
  return findFoodUsage({ foodId, foodUsage })?.meals.find(
    (usage) => usage.mealId === meal
  );
}

const _loadMeal = ({
  dateKey,
  meal,
}: {
  readonly dateKey: Domain.DateKey;
  readonly meal: Domain.MealId;
}) =>
  Effect.gen(function* () {
    const views = yield* NutritionViews.NutritionViews;
    const mealEntries = yield* MealEntries.MealEntries;
    const { view, dayEntries } = yield* Effect.all(
      {
        view: views.mealLogging({ input: { dateKey } }),
        dayEntries: mealEntries.listForDay({ input: { dateKey } }),
      },
      { concurrency: "unbounded" }
    );

    return {
      day: view.day,
      foodUsage: view.foodUsage,
      foods: view.foods,
      mealEntries: Array.sortBy(
        Order.mapInput(
          Order.Number,
          (entry: Domain.MealEntry) => entry.createdAt.epochMilliseconds
        )
      )(dayEntries.filter((entry) => entry.mealId === meal)),
    };
  });

const _searchOrder = ({
  foodUsage,
  foods,
  meal,
}: {
  readonly foodUsage: readonly MealEntries.MealFoodUsage[];
  readonly foods: readonly Domain.Food[];
  readonly meal: Domain.MealId;
}) =>
  Array.sortBy(
    Order.mapInput(
      Order.flip(Order.Number),
      (food: Domain.Food) =>
        findFoodUsage({ foodId: food.id, foodUsage })?.meals.find(
          (usage) => usage.mealId === meal
        )?.latestUsedAt.epochMilliseconds ?? Number.NEGATIVE_INFINITY
    ),
    FoodSearchMachine.foodUserOriginOrder,
    FoodSearchMachine.foodLowercaseNameOrder
  )(foods);

export const MealLoaderStates = Machine.state({
  fields: MealRoute.fields,
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: MealData } },
    Redirecting: { fields: { dateKey: Domain.DateKey } },
    Redirected: {},
  },
});

export const MealLoaderEvents = Machine.events({ Reload: {} });

export const MealLoaderMachine = Machine.make({
  id: "MealLoader",
  root: MealLoaderStates,
  events: MealLoaderEvents,
  input: MealRoute,
  effects: {
    load: ({ dateKey, foodId, meal }: typeof MealRoute.Type) =>
      _loadMeal({ dateKey, meal }).pipe(
        Effect.map((loaded) => {
          const planMeal = loaded.day.selectedPlan.meals.find(
            (candidate) => candidate.id === meal
          );

          return planMeal === undefined
            ? { _tag: "InvalidRoute" as const }
            : {
                _tag: "Ready" as const,
                data: {
                  dateKey,
                  foodUsage: loaded.foodUsage,
                  foods: loaded.foods,
                  initialFoodId: foodId,
                  meal,
                  mealEntries: loaded.mealEntries,
                  mealLabel: planMeal.name,
                },
              };
        }),
        Effect.catchTag("NoMealPlans", (error) =>
          Effect.succeed({
            _tag: "NoMealPlans" as const,
            dateKey: error.dateKey,
          })
        )
      ),
    replaceNewPlan: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;

        yield* navigation.replace({
          pathname: "/plans/new",
          params: { dateKey },
        });
      }),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    foodId: input.foodId,
    meal: input.meal,
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "load",
        input: ({ root }) => ({
          dateKey: root.dateKey,
          foodId: root.foodId,
          meal: root.meal,
        }),
        onDone: {
          branches: [
            { target: "Failed" },
            { target: "Ready" },
            { target: "Redirecting" },
          ],
          resolve: ({ output, select }) =>
            Match.value(output).pipe(
              Match.tagsExhaustive({
                InvalidRoute: () =>
                  select.target("Failed", {
                    data: { message: "Could not find this meal." },
                  }),
                NoMealPlans: ({ dateKey }) =>
                  select.target("Redirecting", { data: { dateKey } }),
                Ready: ({ data }) => select.target("Ready", { data: { data } }),
              })
            ),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({
            message: remoteFailureMessage({
              error,
              fallback: "Could not load this meal.",
            }),
          }),
        },
      },
    },
    Failed: {
      on: { Reload: { target: "Loading" } },
    },
    Ready: {},
    Redirecting: {
      invoke: {
        src: "replaceNewPlan",
        input: ({ state }) => state.dateKey,
        onDone: { target: "Redirected" },
      },
    },
    Redirected: {},
  },
});

export const MealStates = Machine.state({
  fields: {
    addedFoodIds: Schema.Array(Domain.FoodId),
    confirmation: Schema.NullOr(Schema.String),
    dateKey: Domain.DateKey,
    foodUsage: Schema.Array(MealFoodUsage),
    foods: Schema.Array(Domain.Food),
    initialFoodId: Schema.NullOr(Domain.FoodId),
    meal: Domain.MealId,
    mealEntries: Schema.Array(Domain.MealEntry),
    mealLabel: Schema.NonEmptyString,
    notice: Schema.NullOr(Schema.String),
    portionId: Schema.NullOr(Domain.FoodPortionId),
    quantityAccuracy: Domain.QuantityAccuracy,
    quantityAmount: Schema.String,
    quantityUnit: Domain.MeasurementUnit,
  },
  states: {
    Logging: {
      states: {
        Starting: {},
        SelectingFood: {},
        QuickAdding: { fields: { food: Domain.Food } },
        Quantity: {
          fields: { selectedFood: Domain.Food },
          states: {
            Entering: {},
            Submitting: {},
          },
        },
      },
    },
  },
});

export const MealEvents = Machine.events({
  ChangeAccuracy: { accuracy: Domain.QuantityAccuracy },
  ChangeQuantity: { quantityAmount: Schema.String },
  ClearSelectedFood: {},
  SelectMeasurementUnit: { unit: Domain.MeasurementUnit },
  QuickAdd: { food: Domain.Food },
  SelectPortion: { portionId: Domain.FoodPortionId },
  Submit: {},
});

const _addMealEntryNotice = Match.type<{ readonly _tag: string }>().pipe(
  Match.tags({
    FoodNotFound: () =>
      "Could not find that food. Pick another food and try again.",
    MealNotFound: () =>
      "Could not find that food. Pick another food and try again.",
    SchemaError: () => "Enter a quantity greater than zero.",
  }),
  Match.orElse((error) =>
    remoteFailureMessage({
      error,
      fallback:
        "Could not add the meal entry. Check the quantity and try again.",
    })
  )
);

const _emptyQuantity = {
  portionId: null,
  quantityAccuracy: "unspecified",
  quantityAmount: "",
  quantityUnit: "g",
} as const;

export const MealMachine = Machine.make({
  id: "Meal",
  root: MealStates,
  events: Machine.eventsFromSchemas(
    MealEvents,
    FoodSearchMachine.FoodSearchParentEvents
  ),
  input: MealData,
  children: { foodSearch: FoodSearchMachine.FoodSearchChild },
  streams: {
    reloadMeal: (input: {
      readonly dateKey: Domain.DateKey;
      readonly meal: Domain.MealId;
    }) => reloadOnDataChange(_loadMeal(input)),
  },
  effects: {
    addMealEntry: (input: MealEntries.CreateMealEntryInput) =>
      Effect.gen(function* () {
        const mealEntries = yield* MealEntries.MealEntries;
        const dateKey = yield* Schema.decodeEffect(Domain.DateKey)(
          input.dateKey
        );
        const mealId = yield* Schema.decodeEffect(Domain.MealId)(input.mealId);

        yield* mealEntries.create({ input });

        return yield* _loadMeal({ dateKey, meal: mealId });
      }).pipe(
        Effect.timed,
        Effect.tap(([duration]) =>
          Effect.log(`Meal entry saved in ${Duration.toMillis(duration)} ms`)
        ),
        Effect.map(([, saved]) => saved)
      ),
  },
}).handle({
  root: ({ input }) => ({
    ..._emptyQuantity,
    addedFoodIds: [],
    confirmation: null,
    dateKey: input.dateKey,
    foodUsage: input.foodUsage,
    foods: input.foods,
    initialFoodId: input.initialFoodId,
    meal: input.meal,
    mealEntries: input.mealEntries,
    mealLabel: input.mealLabel,
    notice: null,
  }),
  initial: { target: "Logging" },
  states: {
    Logging: {
      initial: { target: "Logging.Starting" },
      invoke: [
        {
          src: "reloadMeal",
          input: ({ root }) => ({ dateKey: root.dateKey, meal: root.meal }),
          onElement: {
            update: {
              root: ({ root, element }) => ({
                ...root,
                foodUsage: element.foodUsage,
                foods: element.foods,
                mealEntries: element.mealEntries,
              }),
            },
            commands: ({ root, element }, enqueue) =>
              enqueue.sendTo(
                FoodSearchMachine.FoodSearchChild,
                FoodSearchMachine.FoodSearchEvents.ChangeFoods({
                  foods: _searchOrder({
                    foodUsage: element.foodUsage,
                    foods: element.foods,
                    meal: root.meal,
                  }),
                })
              ),
          },
          onDone: { stay: true },
        },
        {
          src: "foodSearch",
          input: ({ root }) => ({
            baseOrder: "provided",
            foods: _searchOrder({
              foodUsage: root.foodUsage,
              foods: root.foods,
              meal: root.meal,
            }),
          }),
        },
      ],
      states: {
        Starting: {
          always: {
            branches: [
              { target: "Logging.Quantity", update: "root" },
              { target: "Logging.SelectingFood" },
            ],
            resolve: ({ root, select }) => {
              const initialFood = root.foods.find(
                (food) => food.id === root.initialFoodId
              );

              return initialFood === undefined
                ? select.target("Logging.SelectingFood")
                : select.target("Logging.Quantity", {
                    data: { selectedFood: initialFood },
                    update: {
                      root: {
                        ...root,
                        ...FoodMeasurements.quantitySelectionFromLoggedQuantity(
                          {
                            food: initialFood,
                            quantity: findMealFoodUsage({
                              foodId: initialFood.id,
                              foodUsage: root.foodUsage,
                              meal: root.meal,
                            })?.latestQuantity,
                          }
                        ),
                      },
                    },
                  });
            },
          },
        },
        QuickAdding: {
          invoke: {
            src: "addMealEntry",
            input: ({ root, state }) => {
              const mealUsage = findMealFoodUsage({
                foodId: state.food.id,
                foodUsage: root.foodUsage,
                meal: root.meal,
              });

              return {
                dateKey: root.dateKey,
                foodId: state.food.id,
                mealId: root.meal,
                quantity: FoodMeasurements.mealEntryQuantityInputFromSelection(
                  FoodMeasurements.quantitySelectionFromLoggedQuantity({
                    food: state.food,
                    quantity: mealUsage?.latestQuantity,
                  })
                ),
                quantityAccuracy:
                  mealUsage?.latestQuantityAccuracy ?? "unspecified",
              };
            },
            onDone: {
              target: "Logging.SelectingFood",
              update: {
                root: ({ output, root, state }) => {
                  const mealUsage = findMealFoodUsage({
                    foodId: state.food.id,
                    foodUsage: root.foodUsage,
                    meal: root.meal,
                  });

                  return {
                    ...root,
                    addedFoodIds: [...root.addedFoodIds, state.food.id],
                    confirmation:
                      mealUsage === undefined
                        ? `Added ${state.food.name}`
                        : `Added ${state.food.name}, ${formatLoggedFoodQuantity({ quantity: mealUsage.latestQuantity })}`,
                    foodUsage: output.foodUsage,
                    foods: output.foods,
                    mealEntries: output.mealEntries,
                    notice: null,
                  };
                },
              },
            },
            onFailure: {
              target: "Logging.SelectingFood",
              update: {
                root: ({ root, error }) => ({
                  ...root,
                  confirmation: null,
                  notice: _addMealEntryNotice(error),
                }),
              },
            },
          },
        },
        SelectingFood: {
          on: {
            QuickAdd: {
              target: "Logging.QuickAdding",
              guard: ({ root, event }) =>
                findMealFoodUsage({
                  foodId: event.food.id,
                  foodUsage: root.foodUsage,
                  meal: root.meal,
                }) !== undefined,
              update: {
                root: ({ root }) => ({
                  ...root,
                  confirmation: null,
                  notice: null,
                }),
              },
              data: ({ event }) => ({ food: event.food }),
            },
            FoodSearchSelected: {
              branches: [
                { target: "Logging.Quantity", update: "root" },
                { update: "root" },
              ],
              resolve: ({ event, root, select }) => {
                if (event.food === null) {
                  return select.update({
                    root: { ...root, confirmation: null, notice: null },
                  });
                }

                const mealUsage = findMealFoodUsage({
                  foodId: event.food.id,
                  foodUsage: root.foodUsage,
                  meal: root.meal,
                });
                const quantitySelection =
                  event.selection === "firstMatching" &&
                  root.quantityAmount.trim() !== ""
                    ? {
                        portionId: root.portionId,
                        quantityAmount: root.quantityAmount,
                        quantityUnit: root.quantityUnit,
                      }
                    : FoodMeasurements.quantitySelectionFromLoggedQuantity({
                        food: event.food,
                        quantity: mealUsage?.latestQuantity,
                      });

                return select.target("Logging.Quantity", {
                  data: { selectedFood: event.food },
                  update: {
                    root: {
                      ...root,
                      ...quantitySelection,
                      confirmation: null,
                      notice: null,
                    },
                  },
                });
              },
            },
          },
        },
        Quantity: {
          initial: { target: "Logging.Quantity.Entering" },
          states: {
            Entering: {
              on: {
                ChangeAccuracy: {
                  update: {
                    root: ({ root, event }) => ({
                      ...root,
                      quantityAccuracy: event.accuracy,
                    }),
                  },
                },
                ChangeQuantity: {
                  update: {
                    root: ({ root, event }) => ({
                      ...root,
                      quantityAmount: event.quantityAmount,
                    }),
                  },
                },
                SelectMeasurementUnit: {
                  update: {
                    root: ({ root, event }) => ({
                      ...root,
                      portionId: null,
                      quantityUnit: event.unit,
                    }),
                  },
                },
                SelectPortion: {
                  update: {
                    root: ({ root, event }) => ({
                      ...root,
                      portionId: event.portionId,
                    }),
                  },
                },
                ClearSelectedFood: {
                  target: "Logging.SelectingFood",
                  commands: (_, enqueue) =>
                    enqueue.sendTo(
                      FoodSearchMachine.FoodSearchChild,
                      FoodSearchMachine.FoodSearchEvents.ClearSelectedFood()
                    ),
                },
                Submit: {
                  target: "Logging.Quantity.Submitting",
                  guard: ({ root }) => root.quantityAmount.trim() !== "",
                },
              },
            },
            Submitting: {
              invoke: {
                src: "addMealEntry",
                input: ({ root, ancestors }) => ({
                  dateKey: root.dateKey,
                  foodId: ancestors["Logging.Quantity"].selectedFood.id,
                  mealId: root.meal,
                  quantity:
                    FoodMeasurements.mealEntryQuantityInputFromSelection({
                      portionId: root.portionId,
                      quantityAmount: root.quantityAmount,
                      quantityUnit: root.quantityUnit,
                    }),
                  quantityAccuracy: root.quantityAccuracy,
                }),
                onDone: {
                  target: "Logging.SelectingFood",
                  update: {
                    root: ({ ancestors, output, root }) => ({
                      ...root,
                      ..._emptyQuantity,
                      addedFoodIds: [
                        ...root.addedFoodIds,
                        ancestors["Logging.Quantity"].selectedFood.id,
                      ],
                      confirmation: `Added ${ancestors["Logging.Quantity"].selectedFood.name}`,
                      foodUsage: output.foodUsage,
                      foods: output.foods,
                      initialFoodId: null,
                      mealEntries: output.mealEntries,
                      notice: null,
                    }),
                  },
                  commands: ({ output, root }, enqueue) => {
                    enqueue.sendTo(
                      FoodSearchMachine.FoodSearchChild,
                      FoodSearchMachine.FoodSearchEvents.ClearSelectedFood()
                    );
                    enqueue.sendTo(
                      FoodSearchMachine.FoodSearchChild,
                      FoodSearchMachine.FoodSearchEvents.ChangeFoods({
                        foods: _searchOrder({
                          foodUsage: output.foodUsage,
                          foods: output.foods,
                          meal: root.meal,
                        }),
                      })
                    );
                  },
                },
                onFailure: {
                  target: "Logging.Quantity.Entering",
                  update: {
                    root: ({ root, error }) => ({
                      ...root,
                      notice: _addMealEntryNotice(error),
                    }),
                  },
                },
              },
            },
          },
        },
      },
    },
  },
});
