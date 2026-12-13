import { FoodSearchMachine } from "@mai/machines";
import { Domain, MealEntries, MealRepeats } from "@mai/nutrition";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, Duration, Effect, Match, Order, Schema } from "effect";

import { todayDateKey } from "../lib/date-keys.ts";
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

export const AddMealFoodData = Schema.Struct({
  dateKey: Domain.DateKey,
  foodUsage: Schema.Array(MealFoodUsage),
  foods: Schema.Array(Domain.Food),
  initialFoodId: Schema.NullOr(Domain.FoodId),
  meal: Domain.MealId,
  mealLabel: Schema.NonEmptyString,
  repeat: Schema.NullOr(MealRepeats.MealRepeatSuggestion),
});

export const RepeatMealSource = Schema.Literals(["previous", "usual"]);

export type RepeatMealSource = typeof RepeatMealSource.Type;

export type AddMealFoodData = typeof AddMealFoodData.Type;

const AddMealFoodRoute = Schema.Struct({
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

export function repeatMealEntries({
  repeat,
  source,
}: {
  readonly repeat: MealRepeats.MealRepeatSuggestion | null;
  readonly source: RepeatMealSource;
}) {
  return (
    (source === "previous" ? repeat?.previous : repeat?.usual)?.entries ?? []
  );
}

const _loadMealLogging = (dateKey: Domain.DateKey) =>
  Effect.gen(function* () {
    const views = yield* NutritionViews.NutritionViews;
    return yield* views.mealLogging({ input: { dateKey } });
  });

const _repeatFor = ({
  meal,
  repeats,
}: {
  readonly meal: Domain.MealId;
  readonly repeats: readonly MealRepeats.MealRepeatSuggestion[];
}) => repeats.find((suggestion) => suggestion.mealId === meal) ?? null;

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

export const AddMealFoodLoaderStates = Machine.state({
  fields: AddMealFoodRoute.fields,
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: AddMealFoodData } },
    Redirecting: { fields: { dateKey: Domain.DateKey } },
    Redirected: {},
  },
});

export const AddMealFoodLoaderMachine = Machine.make({
  id: "AddMealFoodLoader",
  root: AddMealFoodLoaderStates,
  events: Machine.events({}),
  input: AddMealFoodRoute,
  effects: {
    load: ({ dateKey, foodId, meal }: typeof AddMealFoodRoute.Type) =>
      Effect.gen(function* () {
        const view = yield* _loadMealLogging(dateKey);
        const planMeal = view.day.selectedPlan.meals.find(
          (candidate) => candidate.id === meal
        );

        if (planMeal === undefined) {
          return { _tag: "InvalidRoute" as const };
        }

        return {
          _tag: "Ready" as const,
          data: {
            dateKey,
            foodUsage: view.foodUsage,
            foods: view.foods,
            initialFoodId: foodId,
            meal,
            mealLabel: planMeal.name,
            repeat: _repeatFor({ repeats: view.repeats, meal }),
          },
        };
      }).pipe(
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
    Failed: {},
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

export const AddMealFoodStates = Machine.state({
  fields: {
    addedFoodIds: Schema.Array(Domain.FoodId),
    confirmation: Schema.NullOr(Schema.String),
    dateKey: Domain.DateKey,
    foodUsage: Schema.Array(MealFoodUsage),
    foods: Schema.Array(Domain.Food),
    initialFoodId: Schema.NullOr(Domain.FoodId),
    meal: Domain.MealId,
    mealLabel: Schema.NonEmptyString,
    notice: Schema.NullOr(Schema.String),
    repeat: Schema.NullOr(MealRepeats.MealRepeatSuggestion),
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
        Repeating: {
          fields: {
            mealEntryIds: Schema.Array(Domain.MealEntryId),
            source: RepeatMealSource,
          },
        },
        Repeated: {},
        Quantity: {
          fields: { selectedFood: Domain.Food },
          states: {
            Entering: {},
            Submitting: {},
            Submitted: {},
          },
        },
      },
    },
  },
});

export const AddMealFoodEvents = Machine.events({
  ChangeAccuracy: { accuracy: Domain.QuantityAccuracy },
  ChangeQuantity: { quantityAmount: Schema.String },
  ClearSelectedFood: {},
  SelectMeasurementUnit: { unit: Domain.MeasurementUnit },
  QuickAdd: { food: Domain.Food },
  RepeatMeal: { source: RepeatMealSource },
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

export const AddMealFoodMachine = Machine.make({
  id: "AddMealFood",
  root: AddMealFoodStates,
  events: Machine.eventsFromSchemas(
    AddMealFoodEvents,
    FoodSearchMachine.FoodSearchParentEvents
  ),
  input: AddMealFoodData,
  children: { foodSearch: FoodSearchMachine.FoodSearchChild },
  streams: {
    reloadMealLogging: (dateKey: Domain.DateKey) =>
      reloadOnDataChange(_loadMealLogging(dateKey)),
  },
  effects: {
    addMealEntry: (input: MealEntries.CreateMealEntryInput) =>
      Effect.gen(function* () {
        const mealEntries = yield* MealEntries.MealEntries;

        yield* mealEntries.create({ input });
      }).pipe(
        Effect.timed,
        Effect.tap(([duration]) =>
          Effect.log(`Meal entry saved in ${Duration.toMillis(duration)} ms`)
        ),
        Effect.map(([, saved]) => saved)
      ),
    copyMealEntries: (input: MealEntries.CopyMealEntriesInput) =>
      Effect.gen(function* () {
        const mealEntries = yield* MealEntries.MealEntries;

        yield* mealEntries.copyToMeal({ input });
      }),
    replaceAfterSubmit: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;
        const today = yield* Effect.sync(todayDateKey);

        yield* dateKey === today
          ? navigation.replace("/")
          : navigation.replace({
              pathname: "/days/[dateKey]",
              params: { dateKey },
            });
      }),
  },
}).handle({
  root: ({ input }) => ({
    addedFoodIds: [],
    confirmation: null,
    dateKey: input.dateKey,
    foodUsage: input.foodUsage,
    foods: input.foods,
    initialFoodId: input.initialFoodId,
    meal: input.meal,
    mealLabel: input.mealLabel,
    notice: null,
    repeat: input.repeat,
    portionId: null,
    quantityAccuracy: "unspecified",
    quantityAmount: "",
    quantityUnit: "g",
  }),
  initial: { target: "Logging" },
  states: {
    Logging: {
      initial: { target: "Logging.Starting" },
      invoke: [
        {
          src: "reloadMealLogging",
          input: ({ root }) => root.dateKey,
          onElement: {
            update: {
              root: ({ root, element }) => ({
                ...root,
                foodUsage: element.foodUsage,
                foods: element.foods,
                repeat: _repeatFor({
                  repeats: element.repeats,
                  meal: root.meal,
                }),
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
                root: ({ root, state }) => {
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
        Repeating: {
          invoke: {
            src: "copyMealEntries",
            input: ({ root, state }) => ({
              dateKey: root.dateKey,
              mealEntryIds: state.mealEntryIds,
              mealId: root.meal,
            }),
            onDone: { target: "Logging.Repeated" },
            onFailure: {
              target: "Logging.SelectingFood",
              update: {
                root: ({ root, error }) => ({
                  ...root,
                  confirmation: null,
                  notice: remoteFailureMessage({
                    error,
                    fallback: "Could not repeat this meal. Please try again.",
                  }),
                }),
              },
            },
          },
        },
        Repeated: {
          invoke: {
            src: "replaceAfterSubmit",
            input: ({ root }) => root.dateKey,
            onDone: { stay: true },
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
            RepeatMeal: {
              target: "Logging.Repeating",
              guard: ({ root, event }) =>
                Array.isReadonlyArrayNonEmpty(
                  repeatMealEntries({
                    repeat: root.repeat,
                    source: event.source,
                  })
                ),
              update: {
                root: ({ root }) => ({
                  ...root,
                  confirmation: null,
                  notice: null,
                }),
              },
              data: ({ root, event }) => ({
                mealEntryIds: repeatMealEntries({
                  repeat: root.repeat,
                  source: event.source,
                }).map((entry) => entry.id),
                source: event.source,
              }),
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
                  branches: [{ target: "Logging.SelectingFood" }],
                  resolve: ({ select }, enqueue) => {
                    enqueue.sendTo(
                      FoodSearchMachine.FoodSearchChild,
                      FoodSearchMachine.FoodSearchEvents.ClearSelectedFood()
                    );

                    return select.target("Logging.SelectingFood");
                  },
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
                onDone: { target: "Logging.Quantity.Submitted" },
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
            Submitted: {
              invoke: {
                src: "replaceAfterSubmit",
                input: ({ root }) => root.dateKey,
                onDone: { stay: true },
              },
            },
          },
        },
      },
    },
  },
});
