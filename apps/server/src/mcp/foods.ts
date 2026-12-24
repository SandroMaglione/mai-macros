import { ChangedFood, DeletedFood, FoodView } from "@mai/api/mcp/tools";
import type {
  DeleteFood,
  EditFood,
  GetFood,
  RemoveFoodPortion,
  RemoveFoodPrice,
  SetFoodPortion,
  SetFoodPrice,
} from "@mai/api/mcp/tools";
import type { Food } from "@mai/nutrition/domain";
import { NutrientNames } from "@mai/nutrition/reporting";
import type { NutrientName } from "@mai/nutrition/reporting";
import { AddedFoodPrice, Foods } from "@mai/nutrition/services/foods";
import type { EditFoodDetailsInput } from "@mai/nutrition/services/foods";
import { Array, Effect, Option } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { refuse } from "./owner-day.ts";
import { refusalsFrom } from "./refusals.ts";
import { normalizeText } from "./text-matching.ts";
import { runToolWrite } from "./tool-writes.ts";
import { foodView, priceMajor } from "./views.ts";

const MaxNameLength = 120;
const MaxEnergyPer100 = 950;
const MaxMacrosPer100 = 105;

const _foodRefusals = refusalsFrom({
  FoodNotFound: {
    reason: "unknown-food",
    message:
      "That food is not in the catalog. Search with search_foods and use a foodId from the results.",
  },
  FoodPortionNotFound: {
    reason: "unknown-portion",
    message: "That food has no such portion. get_food lists its portions.",
  },
  FoodPriceNotFound: {
    reason: "unknown-food",
    message: "That food has no such price. get_food lists its prices.",
  },
  FoodPortionNameAlreadyExists: {
    reason: "invalid-input",
    message:
      "The food already has a portion with this name. Name it in portion to change it.",
  },
  UsedFoodPortionMutationNotAllowed: {
    reason: "food-in-use",
    message:
      "Diary entries use this portion, so it cannot be removed. Change it with set_food_portion instead.",
  },
  FoodDeletionNotAllowed: {
    reason: "food-in-use",
    message:
      "Diary entries use this food, so it cannot be deleted. Correct it with edit_food instead.",
  },
  IncompatibleFoodMeasurement: {
    reason: "invalid-input",
    message:
      "Some entries of this food were logged by weight and others by volume, so it needs to know how much a volume of it weighs. Give gramsPer100Ml, or keep the unit.",
  },
});

export const checkFoodValues = Effect.fnUntraced(function* (options: {
  readonly values: Partial<Record<NutrientName, number>>;
  readonly per100: number;
}) {
  const { values, per100 } = options;
  const maxOf = (name: NutrientName) =>
    name === "energyKcal" ? MaxEnergyPer100 : 100;
  const invalid = NutrientNames.filter((name) => {
    const value = values[name];
    return (
      value !== undefined &&
      !(Number.isFinite(value) && value >= 0 && value * per100 <= maxOf(name))
    );
  });
  if (Array.isReadonlyArrayNonEmpty(invalid)) {
    return yield* refuse({
      reason: "amount-out-of-range",
      message: `Values are out of range: ${invalid
        .map(
          (name) => `${name} ${values[name]} (0 to ${maxOf(name)} per 100 g)`
        )
        .join(", ")}. Check the label.`,
    });
  }
  const macros =
    (values.proteinGrams ?? 0) +
    (values.carbsGrams ?? 0) +
    (values.fatGrams ?? 0);
  if (macros * per100 > MaxMacrosPer100) {
    return yield* refuse({
      reason: "amount-out-of-range",
      message:
        "Protein, carbs and fat add up to more than 100 g per 100 g. Check that the label values are per 100 g, not per serving.",
    });
  }
});

const _checkAmount = (options: {
  readonly value: number;
  readonly what: string;
}) =>
  Number.isFinite(options.value) &&
  options.value > 0 &&
  options.value <= 100_000
    ? Effect.succeed(String(options.value))
    : Effect.fail(
        refuse({
          reason: "amount-out-of-range",
          message: `${options.what} must be more than 0 and at most 100000; got ${options.value}.`,
        })
      );

const _checkText = (options: {
  readonly value: string;
  readonly what: string;
}) => {
  const trimmed = options.value.trim();
  return trimmed === "" || trimmed.length > MaxNameLength
    ? Effect.fail(
        refuse({
          reason: "invalid-input",
          message: `${options.what} must have 1 to ${MaxNameLength} characters.`,
        })
      )
    : Effect.succeed(trimmed);
};

const _portionOf = (options: {
  readonly food: Food;
  readonly portion: string;
}) =>
  Option.match(
    Array.findFirst(
      options.food.portions,
      (portion) =>
        portion.id === options.portion ||
        normalizeText(portion.name) === normalizeText(options.portion)
    ),
    {
      onNone: () =>
        Effect.fail(
          refuse({
            reason: "unknown-portion",
            message: Array.isReadonlyArrayNonEmpty(options.food.portions)
              ? `${options.food.name} has no portion "${options.portion}". Its portions are: ${options.food.portions.map((portion) => portion.name).join(", ")}.`
              : `${options.food.name} has no portions.`,
          })
        ),
      onSome: Effect.succeed,
    }
  );

const _foodLabel = (food: Food) =>
  `${food.name}${food.brand === undefined ? "" : ` (${food.brand})`}`;

const _optionalText = (options: {
  readonly given: number | null | undefined;
  readonly current: number | undefined;
}) =>
  options.given === null
    ? undefined
    : options.given === undefined
      ? options.current === undefined
        ? undefined
        : String(options.current)
      : String(options.given);

const _foodTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const foods = yield* Foods;

    const viewOf = (food: Food) =>
      foods.inspectEdit({ input: { foodId: food.id } }).pipe(
        Effect.map((usage) => foodView({ food, usage })),
        Effect.orDie
      );

    const changed = (options: {
      readonly food: Food;
      readonly changedEntries: number;
      readonly activityId: number;
      readonly text: string;
    }) =>
      Effect.map(viewOf(options.food), (food) => ({
        food,
        changedEntries: options.changedEntries,
        activityId: options.activityId,
        replayed: false,
        summary: `${options.text}${options.changedEntries === 0 ? "" : ` ${options.changedEntries} past ${options.changedEntries === 1 ? "entry" : "entries"} changed with it.`} To reverse it, call undo with activityId ${options.activityId}.`,
      }));

    return {
      get_food: (params: Tool.Parameters<typeof GetFood>) =>
        services.answer(FoodView)(
          Effect.flatMap(services.findFood(params.foodId), viewOf)
        ),

      edit_food: (params: Tool.Parameters<typeof EditFood>) =>
        services.answerWrite({
          tool: "edit_food",
          params,
          success: ChangedFood,
        })(
          Effect.gen(function* () {
            const food = yield* services.findFood(params.foodId);
            const {
              idempotencyKey: _key,
              foodId: _foodId,
              ...changes
            } = params;
            if (
              Object.values(changes).every((change) => change === undefined)
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message: "Say what to change: the name, brand or a value.",
              });
            }
            const name = yield* _checkText({
              value: params.name ?? food.name,
              what: "The name",
            });
            const brand =
              params.brand === null
                ? undefined
                : params.brand === undefined
                  ? food.brand
                  : yield* _checkText({
                      value: params.brand,
                      what: "The brand",
                    });
            const reference = food.nutritionReference;
            yield* checkFoodValues({
              values: Object.fromEntries(
                NutrientNames.flatMap((nutrient) => {
                  const value = params[nutrient] ?? food[nutrient];
                  return value === undefined || params[nutrient] === undefined
                    ? []
                    : [[nutrient, value]];
                })
              ),
              per100:
                reference.unit === "g" || reference.unit === "ml"
                  ? 100 / reference.amount
                  : 0,
            });
            const conversion =
              params.gramsPer100Ml === null
                ? undefined
                : params.gramsPer100Ml === undefined
                  ? food.massVolumeConversion === undefined
                    ? undefined
                    : {
                        mass: {
                          amount: String(food.massVolumeConversion.mass.amount),
                          unit: food.massVolumeConversion.mass.unit,
                        },
                        volume: {
                          amount: String(
                            food.massVolumeConversion.volume.amount
                          ),
                          unit: food.massVolumeConversion.volume.unit,
                        },
                      }
                  : {
                      mass: {
                        amount: yield* _checkAmount({
                          value: params.gramsPer100Ml,
                          what: "gramsPer100Ml",
                        }),
                        unit: "g" as const,
                      },
                      volume: { amount: "100", unit: "ml" as const },
                    };
            const input: EditFoodDetailsInput = {
              foodId: food.id,
              name,
              brand,
              nutritionReference: {
                amount: String(reference.amount),
                unit: reference.unit,
              },
              energyKcal: String(params.energyKcal ?? food.energyKcal),
              proteinGrams: String(params.proteinGrams ?? food.proteinGrams),
              carbsGrams: String(params.carbsGrams ?? food.carbsGrams),
              fatGrams: String(params.fatGrams ?? food.fatGrams),
              fiberGrams: _optionalText({
                given: params.fiberGrams,
                current: food.fiberGrams,
              }),
              sugarGrams: _optionalText({
                given: params.sugarGrams,
                current: food.sugarGrams,
              }),
              saturatedFatGrams: _optionalText({
                given: params.saturatedFatGrams,
                current: food.saturatedFatGrams,
              }),
              saltGrams: _optionalText({
                given: params.saltGrams,
                current: food.saltGrams,
              }),
              massVolumeConversion: conversion,
            };
            return yield* runToolWrite({
              tool: "edit_food",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: input,
              success: ChangedFood,
              write: _foodRefusals(foods.editFoodDetails({ input })),
              respond: ({ result, activityId }) =>
                changed({
                  food: result.food,
                  changedEntries: result.revisedMealEntryCount,
                  activityId,
                  text: `Changed ${_foodLabel(result.food)}.`,
                }),
            });
          })
        ),

      delete_food: (params: Tool.Parameters<typeof DeleteFood>) =>
        services.answerWrite({
          tool: "delete_food",
          params,
          success: DeletedFood,
        })(
          runToolWrite({
            tool: "delete_food",
            idempotencyKey: params.idempotencyKey,
            params,
            success: DeletedFood,
            write: _foodRefusals(
              Effect.flatMap(services.findFood(params.foodId), (food) =>
                foods.deleteUnused({ input: { foodId: food.id } })
              )
            ),
            respond: ({ result, activityId }) =>
              Effect.succeed({
                foodId: result.food.id,
                name: result.food.name,
                activityId,
                replayed: false,
                summary: `Deleted ${_foodLabel(result.food)} from the catalog. To bring it back, call undo with activityId ${activityId}.`,
              }),
          })
        ),

      set_food_portion: (params: Tool.Parameters<typeof SetFoodPortion>) =>
        services.answerWrite({
          tool: "set_food_portion",
          params,
          success: ChangedFood,
        })(
          Effect.gen(function* () {
            const food = yield* services.findFood(params.foodId);
            const previous =
              params.portion === undefined
                ? null
                : yield* _portionOf({ food, portion: params.portion });
            if (
              previous === null &&
              (params.name === undefined || params.amount === undefined)
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message:
                  "A new portion needs a name and an amount, such as Slice and 30. To change a portion, name it in portion.",
              });
            }
            const name = yield* _checkText({
              value: params.name ?? previous?.name ?? "",
              what: "The portion's name",
            });
            const size = {
              amount: yield* _checkAmount({
                value: params.amount ?? previous?.size.amount ?? 0,
                what: "The portion's amount",
              }),
              unit: params.unit ?? previous?.size.unit ?? ("g" as const),
            };
            const text = `${name} of ${_foodLabel(food)} is ${size.amount} ${size.unit} now.`;
            return yield* runToolWrite({
              tool: "set_food_portion",
              idempotencyKey: params.idempotencyKey,
              params,
              success: ChangedFood,
              write: _foodRefusals(
                Effect.gen(function* () {
                  return previous === null
                    ? yield* foods.addFoodPortion({
                        input: { foodId: food.id, name, size },
                      })
                    : yield* foods.editFoodPortionEverywhere({
                        input: {
                          foodId: food.id,
                          portionId: previous.id,
                          name,
                          size,
                        },
                      });
                })
              ),
              respond: ({ result, activityId }) =>
                changed({
                  food: result.food,
                  changedEntries:
                    result._tag === "EditedFoodPortion"
                      ? result.revisedMealEntryCount
                      : 0,
                  activityId,
                  text,
                }),
            });
          })
        ),

      remove_food_portion: (
        params: Tool.Parameters<typeof RemoveFoodPortion>
      ) =>
        services.answerWrite({
          tool: "remove_food_portion",
          params,
          success: ChangedFood,
        })(
          runToolWrite({
            tool: "remove_food_portion",
            idempotencyKey: params.idempotencyKey,
            params,
            success: ChangedFood,
            write: _foodRefusals(
              Effect.gen(function* () {
                const food = yield* services.findFood(params.foodId);
                const portion = yield* _portionOf({
                  food,
                  portion: params.portion,
                });
                return yield* foods.removeUnusedFoodPortion({
                  input: { foodId: food.id, portionId: portion.id },
                });
              })
            ),
            respond: ({ result, activityId }) =>
              changed({
                food: result.food,
                changedEntries: 0,
                activityId,
                text: `Removed the portion ${result.portion.name} of ${_foodLabel(result.food)}.`,
              }),
          })
        ),

      set_food_price: (params: Tool.Parameters<typeof SetFoodPrice>) =>
        services.answerWrite({
          tool: "set_food_price",
          params,
          success: ChangedFood,
        })(
          Effect.gen(function* () {
            const food = yield* services.findFood(params.foodId);
            const previous = food.prices.find(
              (price) => price.id === params.priceId
            );
            if (params.priceId !== undefined && previous === undefined) {
              return yield* refuse({
                reason: "unknown-food",
                message: `${food.name} has no price with this id. get_food lists its prices.`,
              });
            }
            const price =
              params.price ??
              (previous === undefined ? undefined : priceMajor(previous));
            const currency = params.currency ?? previous?.currency;
            const amount = params.amount ?? previous?.referenceQuantity.amount;
            const unit = params.unit ?? previous?.referenceQuantity.unit ?? "g";
            if (
              price === undefined ||
              currency === undefined ||
              amount === undefined
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message:
                  "A new price needs price, currency and amount, such as 3.20 EUR for 500 g.",
              });
            }
            const fields = {
              foodId: food.id,
              price: yield* _checkAmount({ value: price, what: "The price" }),
              currency,
              referenceQuantity: {
                amount: yield* _checkAmount({
                  value: amount,
                  what: "The amount the price is for",
                }),
                unit,
              },
            };
            return yield* runToolWrite({
              tool: "set_food_price",
              idempotencyKey: params.idempotencyKey,
              params,
              success: ChangedFood,
              write: _foodRefusals(
                Effect.gen(function* () {
                  const saved =
                    previous === undefined
                      ? yield* foods.addFoodPrice({ input: fields })
                      : yield* foods.editFoodPrice({
                          input: { ...fields, priceId: previous.id },
                        });
                  const makeCurrent =
                    params.current ?? saved instanceof AddedFoodPrice;
                  if (makeCurrent === saved.price.isCurrent) {
                    return saved;
                  }
                  return yield* foods.selectCurrentFoodPrice({
                    input: {
                      foodId: food.id,
                      priceId: makeCurrent ? saved.price.id : null,
                    },
                  });
                })
              ),
              respond: ({ result, activityId }) =>
                changed({
                  food: result.food,
                  changedEntries: 0,
                  activityId,
                  text: `${_foodLabel(food)} costs ${fields.price} ${currency} for ${fields.referenceQuantity.amount} ${unit}.`,
                }),
            });
          })
        ),

      remove_food_price: (params: Tool.Parameters<typeof RemoveFoodPrice>) =>
        services.answerWrite({
          tool: "remove_food_price",
          params,
          success: ChangedFood,
        })(
          runToolWrite({
            tool: "remove_food_price",
            idempotencyKey: params.idempotencyKey,
            params,
            success: ChangedFood,
            write: _foodRefusals(
              Effect.gen(function* () {
                const food = yield* services.findFood(params.foodId);
                const price = yield* Option.match(
                  Array.findFirst(
                    food.prices,
                    (candidate) => candidate.id === params.priceId
                  ),
                  {
                    onNone: () =>
                      Effect.fail(
                        refuse({
                          reason: "unknown-food",
                          message: `${food.name} has no price with this id. get_food lists its prices.`,
                        })
                      ),
                    onSome: Effect.succeed,
                  }
                );
                return yield* foods.removeFoodPrice({
                  input: { foodId: food.id, priceId: price.id },
                });
              })
            ),
            respond: ({ result, activityId }) =>
              changed({
                food: result.food,
                changedEntries: 0,
                activityId,
                text: `Removed a price of ${_foodLabel(result.food)}.`,
              }),
          })
        ),
    };
  });

export const foodReadTools = (services: ToolServices) =>
  Effect.map(_foodTools(services), (tools) => ({ get_food: tools.get_food }));

export const foodWriteTools = (services: ToolServices) =>
  Effect.map(_foodTools(services), ({ get_food: _read, ...tools }) => tools);
