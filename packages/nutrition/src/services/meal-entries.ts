import {
  DateKey,
  type Food,
  FoodId,
  FoodPortionId,
  LoggedFoodQuantity,
  MealEntry,
  CatalogMealEntry,
  OneOffMealEntry,
  OneOffDetails,
  QuantityAccuracy,
  MealEntryId,
  MealId,
  MeasurementUnit,
  PlanId,
} from "../domain.ts";
import {
  Array,
  Context,
  Data,
  DateTime,
  Effect,
  Layer,
  MutableHashMap,
  Option,
  Order,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";

import { NutritionStore } from "./store.ts";
import { ensureDailyLog } from "./daily-logs.ts";
import * as Measurements from "../measurements.ts";
import * as MealRepeats from "../meal-repeats.ts";

const _FormPositiveNumber = Schema.NumberFromString.check(
  Schema.isFinite(),
  Schema.isGreaterThan(0)
);

export const MealEntryQuantityInput = Schema.Union([
  Schema.TaggedStruct("MeasuredFoodQuantity", {
    amount: _FormPositiveNumber,
    unit: MeasurementUnit,
  }),
  Schema.TaggedStruct("PortionFoodQuantity", {
    count: _FormPositiveNumber,
    portionId: FoodPortionId,
  }),
]);

export type MealEntryQuantityInput = typeof MealEntryQuantityInput.Encoded;

const _EatenAtInput = Schema.optional(Schema.DateTimeUtcFromMillis);

const _CreateMealEntryInputSchema = Schema.Struct({
  dateKey: DateKey,
  mealId: MealId,
  foodId: FoodId,
  quantity: MealEntryQuantityInput,
  quantityAccuracy: Schema.optional(QuantityAccuracy),
  eatenAt: _EatenAtInput,
});

export const CreateOneOffEntryInput = Schema.Struct({
  dateKey: DateKey,
  mealId: MealId,
  ...OneOffDetails.fields,
  eatenAt: _EatenAtInput,
});
export type CreateOneOffEntryInput = typeof CreateOneOffEntryInput.Encoded;
export const ReviseOneOffEntryInput = Schema.Struct({
  mealEntryId: MealEntryId,
  ...OneOffDetails.fields,
});
export type ReviseOneOffEntryInput = typeof ReviseOneOffEntryInput.Encoded;

const _ListMealEntriesForDayInput = Schema.Struct({
  dateKey: DateKey,
});

const _ReviseMealEntryInput = Schema.Struct({
  mealEntryId: MealEntryId,
  quantity: MealEntryQuantityInput,
  quantityAccuracy: Schema.optional(QuantityAccuracy),
});

const _DeleteMealEntryInput = Schema.Struct({
  mealEntryId: MealEntryId,
});

const _CopyMealEntriesInput = Schema.Struct({
  dateKey: DateKey,
  mealId: MealId,
  mealEntryIds: Schema.Array(MealEntryId).check(Schema.isNonEmpty()),
  eatenAt: _EatenAtInput,
});

const _SetEatenAtInput = Schema.Struct({
  mealEntryId: MealEntryId,
  eatenAt: Schema.NullOr(Schema.DateTimeUtcFromMillis),
});

const _ListRepeatSuggestionsInput = Schema.Struct({
  dateKey: DateKey,
  planId: PlanId,
});

const _mealEntryCreatedAtOrder = Order.mapInput(
  Order.Number,
  (mealEntry: MealEntry) => mealEntry.createdAt.epochMilliseconds
);

export type CreateMealEntryInput = typeof _CreateMealEntryInputSchema.Encoded;

export type DeleteMealEntryInput = typeof _DeleteMealEntryInput.Encoded;

export type CopyMealEntriesInput = typeof _CopyMealEntriesInput.Encoded;

export type SetEatenAtInput = typeof _SetEatenAtInput.Encoded;

export type ListRepeatSuggestionsInput =
  typeof _ListRepeatSuggestionsInput.Encoded;

export type ListMealEntriesForDayInput =
  typeof _ListMealEntriesForDayInput.Encoded;

export type ReviseMealEntryInput = typeof _ReviseMealEntryInput.Encoded;

export type MealFoodUsage = {
  readonly foodId: FoodId;
  readonly latestQuantity: CatalogMealEntry["quantity"];
  readonly latestUsedAt: MealEntry["createdAt"];
  readonly meals: readonly {
    readonly latestQuantity: CatalogMealEntry["quantity"];
    readonly latestQuantityAccuracy: CatalogMealEntry["quantityAccuracy"];
    readonly latestUsedAt: MealEntry["createdAt"];
    readonly mealId: MealEntry["mealId"];
  }[];
};

type MutableMealFoodUsage = {
  foodId: MealFoodUsage["foodId"];
  latestQuantity: MealFoodUsage["latestQuantity"];
  latestUsedAt: MealFoodUsage["latestUsedAt"];
  meals: {
    latestQuantity: CatalogMealEntry["quantity"];
    latestQuantityAccuracy: CatalogMealEntry["quantityAccuracy"];
    latestUsedAt: MealEntry["createdAt"];
    mealId: MealEntry["mealId"];
  }[];
  mealIndexes: MutableHashMap.MutableHashMap<MealId, number>;
};

export class CreatedMealEntry<
  Entry extends MealEntry = MealEntry,
> extends Data.TaggedClass("CreatedMealEntry")<{
  readonly mealEntry: Entry;
}> {}

export class CopiedMealEntries extends Data.TaggedClass("CopiedMealEntries")<{
  readonly mealEntries: readonly MealEntry[];
}> {}

export class DeletedMealEntry extends Data.TaggedClass("DeletedMealEntry")<{
  readonly mealEntry: MealEntry;
}> {}

export class FoodNotFound extends Data.TaggedError("FoodNotFound")<{
  readonly foodId: FoodId;
}> {}

export class FoodPortionNotFound extends Data.TaggedError(
  "FoodPortionNotFound"
)<{
  readonly foodId: FoodId;
  readonly portionId: FoodPortionId;
}> {}

export class MealEntryNotFound extends Data.TaggedError("MealEntryNotFound")<{
  readonly mealEntryId: MealEntryId;
}> {}

export class MealNotFound extends Data.TaggedError("MealNotFound")<{
  readonly mealId: MealId;
}> {}

export class RevisedMealEntry<
  Entry extends MealEntry = MealEntry,
> extends Data.TaggedClass("RevisedMealEntry")<{
  readonly mealEntry: Entry;
  readonly previousMealEntry: Entry;
}> {}

export class MealEntries extends Context.Service<MealEntries>()("MealEntries", {
  make: Effect.gen(function* () {
    const store = yield* NutritionStore;
    const crypto = yield* SecureRandom.SecureRandom;

    return {
      createOneOff: Effect.fn("MealEntries.createOneOff")(function* ({
        input,
      }: {
        readonly input: CreateOneOffEntryInput;
      }) {
        const decoded = yield* Schema.decodeEffect(CreateOneOffEntryInput)(
          input
        );
        const day = yield* ensureDailyLog({ dateKey: decoded.dateKey, store });
        const plan = (yield* store.findPlanById(day.planId))[0];
        if (!plan?.meals.some((meal) => meal.id === decoded.mealId))
          return yield* new MealNotFound({ mealId: decoded.mealId });
        const now = DateTime.toEpochMillis(yield* DateTime.now);
        const { eatenAt, ...fields } = decoded;
        const entry = yield* Schema.decodeEffect(OneOffMealEntry)({
          ...fields,
          name: decoded.name.trim(),
          kind: "one-off",
          id: yield* crypto.uuidV4(),
          ...(eatenAt === undefined
            ? {}
            : { eatenAt: DateTime.toEpochMillis(eatenAt) }),
          createdAt: now,
          updatedAt: now,
        });
        yield* store.insertMealEntry(entry);
        return new CreatedMealEntry({ mealEntry: entry });
      }),
      reviseOneOff: Effect.fn("MealEntries.reviseOneOff")(function* ({
        input,
      }: {
        readonly input: ReviseOneOffEntryInput;
      }) {
        const decoded = yield* Schema.decodeEffect(ReviseOneOffEntryInput)(
          input
        );
        const previous = (yield* store.findMealEntryById(
          decoded.mealEntryId
        ))[0];
        if (previous?.kind !== "one-off")
          return yield* new MealEntryNotFound({
            mealEntryId: decoded.mealEntryId,
          });
        const encoded = yield* Schema.encodeEffect(OneOffMealEntry)(previous);
        const entry = yield* Schema.decodeEffect(OneOffMealEntry)({
          ...encoded,
          ...decoded,
          name: decoded.name.trim(),
          updatedAt: DateTime.toEpochMillis(yield* DateTime.now),
        });
        yield* store.upsertMealEntry(entry);
        return new RevisedMealEntry({
          mealEntry: entry,
          previousMealEntry: previous,
        });
      }),
      listOneOffHistory: Effect.fn("MealEntries.listOneOffHistory")(
        function* () {
          return yield* store.findOneOffMealEntries;
        }
      ),
      listForDay: Effect.fn("MealEntries.listForDay")(function* ({
        input,
      }: {
        readonly input: ListMealEntriesForDayInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(
          _ListMealEntriesForDayInput
        )(input);
        const mealEntries = yield* store.findMealEntriesByDate(
          decodedInput.dateKey
        );

        return Array.sortBy(_mealEntryCreatedAtOrder)(mealEntries);
      }),

      listFoodUsage: Effect.fn("MealEntries.listFoodUsage")(function* () {
        const mealEntries = yield* store.findMealEntriesForFoodUsage;
        const foodUsage: MutableMealFoodUsage[] = [];
        const foodUsageById = MutableHashMap.empty<
          FoodId,
          MutableMealFoodUsage
        >();

        for (const mealEntry of mealEntries) {
          const existingFoodUsage = MutableHashMap.get(
            foodUsageById,
            mealEntry.foodId
          ).pipe(Option.getOrUndefined);

          if (existingFoodUsage === undefined) {
            const usage: MutableMealFoodUsage = {
              foodId: mealEntry.foodId,
              latestQuantity: mealEntry.quantity,
              latestUsedAt: mealEntry.createdAt,
              meals: [
                {
                  latestQuantity: mealEntry.quantity,
                  latestQuantityAccuracy: mealEntry.quantityAccuracy,
                  latestUsedAt: mealEntry.createdAt,
                  mealId: mealEntry.mealId,
                },
              ],
              mealIndexes: MutableHashMap.make([mealEntry.mealId, 0]),
            };

            foodUsage.push(usage);
            MutableHashMap.set(foodUsageById, mealEntry.foodId, usage);
            continue;
          }

          if (
            mealEntry.createdAt.epochMilliseconds >=
            existingFoodUsage.latestUsedAt.epochMilliseconds
          ) {
            existingFoodUsage.latestQuantity = mealEntry.quantity;
            existingFoodUsage.latestUsedAt = mealEntry.createdAt;
          }

          const mealIndex = MutableHashMap.get(
            existingFoodUsage.mealIndexes,
            mealEntry.mealId
          ).pipe(Option.getOrUndefined);

          if (mealIndex === undefined) {
            MutableHashMap.set(
              existingFoodUsage.mealIndexes,
              mealEntry.mealId,
              existingFoodUsage.meals.length
            );
            existingFoodUsage.meals.push({
              latestQuantity: mealEntry.quantity,
              latestQuantityAccuracy: mealEntry.quantityAccuracy,
              latestUsedAt: mealEntry.createdAt,
              mealId: mealEntry.mealId,
            });
            continue;
          }

          const existingMealUsage = existingFoodUsage.meals[mealIndex];

          if (
            existingMealUsage !== undefined &&
            mealEntry.createdAt.epochMilliseconds >=
              existingMealUsage.latestUsedAt.epochMilliseconds
          ) {
            existingFoodUsage.meals[mealIndex] = {
              latestQuantity: mealEntry.quantity,
              latestQuantityAccuracy: mealEntry.quantityAccuracy,
              latestUsedAt: mealEntry.createdAt,
              mealId: mealEntry.mealId,
            };
          }
        }

        return foodUsage.map<MealFoodUsage>((usage) => ({
          foodId: usage.foodId,
          latestQuantity: usage.latestQuantity,
          latestUsedAt: usage.latestUsedAt,
          meals: usage.meals,
        }));
      }),

      create: Effect.fn("MealEntries.create")(function* ({
        input,
      }: {
        readonly input: CreateMealEntryInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(
          _CreateMealEntryInputSchema
        )(input);

        const foods = yield* store.findFoodById(decodedInput.foodId);

        return yield* Array.head(foods).pipe(
          Option.match({
            onNone: () =>
              new FoodNotFound({
                foodId: decodedInput.foodId,
              }),
            onSome: (food) =>
              Effect.gen(function* () {
                const dailyLog = yield* ensureDailyLog({
                  dateKey: decodedInput.dateKey,
                  store,
                });
                const plans = yield* store.findPlanById(dailyLog.planId);
                const plan = yield* Array.head(plans).pipe(
                  Option.match({
                    onNone: () =>
                      new MealNotFound({
                        mealId: decodedInput.mealId,
                      }),
                    onSome: Effect.succeed,
                  })
                );

                if (
                  !plan.meals.some((meal) => meal.id === decodedInput.mealId)
                ) {
                  return yield* new MealNotFound({
                    mealId: decodedInput.mealId,
                  });
                }

                const quantity = yield* _loggedQuantityFromInput({
                  food,
                  input: decodedInput.quantity,
                });
                const nutritionMultiplier =
                  yield* Measurements.nutritionMultiplierFromQuantity({
                    food,
                    quantity,
                  });
                const now = DateTime.toEpochMillis(yield* DateTime.now);
                const mealEntry = yield* Schema.decodeEffect(CatalogMealEntry)({
                  id: yield* crypto.uuidV4(),
                  dateKey: decodedInput.dateKey,
                  mealId: decodedInput.mealId,
                  foodId: decodedInput.foodId,
                  quantityAccuracy:
                    decodedInput.quantityAccuracy ?? "unspecified",
                  quantity,
                  nutritionMultiplier,
                  ...(decodedInput.eatenAt === undefined
                    ? {}
                    : {
                        eatenAt: DateTime.toEpochMillis(decodedInput.eatenAt),
                      }),
                  createdAt: now,
                  updatedAt: now,
                });

                yield* store.insertMealEntry(mealEntry);

                return new CreatedMealEntry({
                  mealEntry,
                });
              }),
          })
        );
      }),

      revise: Effect.fn("MealEntries.revise")(function* ({
        input,
      }: {
        readonly input: ReviseMealEntryInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(_ReviseMealEntryInput)(
          input
        );
        const mealEntries = yield* store.findMealEntryById(
          decodedInput.mealEntryId
        );

        return yield* Array.head(mealEntries).pipe(
          Option.match({
            onNone: () =>
              new MealEntryNotFound({
                mealEntryId: decodedInput.mealEntryId,
              }),
            onSome: (previousMealEntry) =>
              Effect.gen(function* () {
                if (previousMealEntry.kind !== "catalog")
                  return yield* new MealEntryNotFound({
                    mealEntryId: decodedInput.mealEntryId,
                  });
                const foods = yield* store.findFoodById(
                  previousMealEntry.foodId
                );
                const food = yield* Array.head(foods).pipe(
                  Option.match({
                    onNone: () =>
                      new FoodNotFound({
                        foodId: previousMealEntry.foodId,
                      }),
                    onSome: Effect.succeed,
                  })
                );
                const quantity = yield* _loggedQuantityFromInput({
                  food,
                  input: decodedInput.quantity,
                });
                const nutritionMultiplier =
                  yield* Measurements.nutritionMultiplierFromQuantity({
                    food,
                    quantity,
                  });
                const encodedPreviousMealEntry =
                  yield* Schema.encodeEffect(CatalogMealEntry)(
                    previousMealEntry
                  );
                const mealEntry = yield* Schema.decodeEffect(CatalogMealEntry)({
                  ...encodedPreviousMealEntry,
                  quantityAccuracy:
                    decodedInput.quantityAccuracy ??
                    previousMealEntry.quantityAccuracy,
                  quantity,
                  nutritionMultiplier,
                  updatedAt: DateTime.toEpochMillis(yield* DateTime.now),
                });

                yield* store.upsertMealEntry(mealEntry);

                return new RevisedMealEntry({
                  mealEntry,
                  previousMealEntry,
                });
              }),
          })
        );
      }),

      copyToMeal: Effect.fn("MealEntries.copyToMeal")(function* ({
        input,
      }: {
        readonly input: CopyMealEntriesInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(_CopyMealEntriesInput)(
          input
        );
        const sourceEntries = yield* Effect.forEach(
          decodedInput.mealEntryIds,
          (mealEntryId) =>
            store.findMealEntryById(mealEntryId).pipe(
              Effect.flatMap((mealEntries) =>
                Array.head(mealEntries).pipe(
                  Option.match({
                    onNone: () => new MealEntryNotFound({ mealEntryId }),
                    onSome: Effect.succeed,
                  })
                )
              )
            )
        );
        const dailyLog = yield* ensureDailyLog({
          dateKey: decodedInput.dateKey,
          store,
        });
        const plan = Array.head(yield* store.findPlanById(dailyLog.planId));

        if (
          Option.isNone(plan) ||
          !plan.value.meals.some((meal) => meal.id === decodedInput.mealId)
        ) {
          return yield* new MealNotFound({ mealId: decodedInput.mealId });
        }

        const now = DateTime.toEpochMillis(yield* DateTime.now);
        const eatenAt =
          decodedInput.eatenAt === undefined
            ? {}
            : { eatenAt: DateTime.toEpochMillis(decodedInput.eatenAt) };
        const mealEntries = yield* Effect.forEach(
          sourceEntries,
          (sourceEntry) =>
            Effect.gen(function* () {
              const target = {
                id: yield* crypto.uuidV4(),
                dateKey: decodedInput.dateKey,
                mealId: decodedInput.mealId,
                ...eatenAt,
                createdAt: now,
                updatedAt: now,
              };

              if (sourceEntry.kind === "one-off") {
                const { eatenAt: _sourceEatenAt, ...encoded } =
                  yield* Schema.encodeEffect(OneOffMealEntry)(sourceEntry);

                return yield* Schema.decodeEffect(OneOffMealEntry)({
                  ...encoded,
                  ...target,
                });
              }

              const { eatenAt: _sourceEatenAt, ...encoded } =
                yield* Schema.encodeEffect(CatalogMealEntry)(sourceEntry);

              return yield* Schema.decodeEffect(CatalogMealEntry)({
                ...encoded,
                ...target,
              });
            })
        );

        yield* store.insertMealEntries(mealEntries);

        return new CopiedMealEntries({ mealEntries });
      }),

      listRepeatSuggestions: Effect.fn("MealEntries.listRepeatSuggestions")(
        function* ({ input }: { readonly input: ListRepeatSuggestionsInput }) {
          const decodedInput = yield* Schema.decodeEffect(
            _ListRepeatSuggestionsInput
          )(input);
          const targetPlan = Array.head(
            yield* store.findPlanById(decodedInput.planId)
          );

          if (Option.isNone(targetPlan)) {
            return [];
          }

          const mealEntries = yield* store.findMealEntriesForRecentDays({
            beforeDateKey: decodedInput.dateKey,
            dayLimit: MealRepeats.PreviousMealLookbackDays,
          });
          const dateKeys = mealEntries.map((entry) => entry.dateKey).sort();
          const startDateKey = dateKeys[0];
          const endDateKey = dateKeys[dateKeys.length - 1];

          if (startDateKey === undefined || endDateKey === undefined) {
            return targetPlan.value.meals.map(
              (meal): MealRepeats.MealRepeatSuggestion => ({
                mealId: meal.id,
                previous: null,
                usual: null,
              })
            );
          }

          const dailyLogs = yield* store.findDailyLogsByRange({
            endDateKey,
            startDateKey,
          });
          const plans = yield* store.findPlansByIds(
            Array.dedupe(dailyLogs.map((dailyLog) => dailyLog.planId))
          );
          const sourceDays = MealRepeats.groupMealRepeatSourceDays({
            dailyLogs,
            mealEntries,
            plans,
          });

          return targetPlan.value.meals.map((meal) =>
            MealRepeats.buildMealRepeatSuggestion({
              sourceDays,
              targetMealId: meal.id,
              targetPlan: targetPlan.value,
            })
          );
        }
      ),

      setEatenAt: Effect.fn("MealEntries.setEatenAt")(function* ({
        input,
      }: {
        readonly input: SetEatenAtInput;
      }) {
        const decodedInput =
          yield* Schema.decodeEffect(_SetEatenAtInput)(input);
        const previousMealEntry = (yield* store.findMealEntryById(
          decodedInput.mealEntryId
        ))[0];
        if (previousMealEntry === undefined) {
          return yield* new MealEntryNotFound({
            mealEntryId: decodedInput.mealEntryId,
          });
        }
        const changes = {
          ...(decodedInput.eatenAt === null
            ? {}
            : { eatenAt: DateTime.toEpochMillis(decodedInput.eatenAt) }),
          updatedAt: DateTime.toEpochMillis(yield* DateTime.now),
        };
        const mealEntry: MealEntry =
          previousMealEntry.kind === "one-off"
            ? yield* Effect.gen(function* () {
                const { eatenAt: _previous, ...encoded } =
                  yield* Schema.encodeEffect(OneOffMealEntry)(
                    previousMealEntry
                  );
                return yield* Schema.decodeEffect(OneOffMealEntry)({
                  ...encoded,
                  ...changes,
                });
              })
            : yield* Effect.gen(function* () {
                const { eatenAt: _previous, ...encoded } =
                  yield* Schema.encodeEffect(CatalogMealEntry)(
                    previousMealEntry
                  );
                return yield* Schema.decodeEffect(CatalogMealEntry)({
                  ...encoded,
                  ...changes,
                });
              });
        yield* store.upsertMealEntry(mealEntry);
        return new RevisedMealEntry({ mealEntry, previousMealEntry });
      }),

      delete: Effect.fn("MealEntries.delete")(function* ({
        input,
      }: {
        readonly input: DeleteMealEntryInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(_DeleteMealEntryInput)(
          input
        );
        const mealEntries = yield* store.findMealEntryById(
          decodedInput.mealEntryId
        );

        return yield* Array.head(mealEntries).pipe(
          Option.match({
            onNone: () =>
              new MealEntryNotFound({
                mealEntryId: decodedInput.mealEntryId,
              }),
            onSome: (mealEntry) =>
              Effect.gen(function* () {
                yield* store.deleteMealEntry(decodedInput.mealEntryId);

                return new DeletedMealEntry({
                  mealEntry,
                });
              }),
          })
        );
      }),
    };
  }),
}) {
  static readonly layer = Layer.effect(this)(this.make);
}

const _loggedQuantityFromInput = Effect.fn(
  "MealEntries.loggedQuantityFromInput"
)(function* ({
  food,
  input,
}: {
  readonly food: Food;
  readonly input: typeof MealEntryQuantityInput.Type;
}) {
  if (input._tag === "MeasuredFoodQuantity") {
    return yield* Schema.decodeEffect(LoggedFoodQuantity)(input);
  }

  const portion = food.portions.find(
    (candidate) => candidate.id === input.portionId
  );

  if (portion === undefined) {
    return yield* new FoodPortionNotFound({
      foodId: food.id,
      portionId: input.portionId,
    });
  }

  return yield* Schema.decodeEffect(LoggedFoodQuantity)({
    _tag: "PortionFoodQuantity",
    count: input.count,
    portionId: portion.id,
    portionName: portion.name,
    portionSize: portion.size,
  });
});

export const MealEntriesInputSchemas = {
  createOneOff: CreateOneOffEntryInput,
  reviseOneOff: ReviseOneOffEntryInput,
  listForDay: _ListMealEntriesForDayInput,
  create: _CreateMealEntryInputSchema,
  revise: _ReviseMealEntryInput,
  copyToMeal: _CopyMealEntriesInput,
  listRepeatSuggestions: _ListRepeatSuggestionsInput,
  setEatenAt: _SetEatenAtInput,
  delete: _DeleteMealEntryInput,
};
