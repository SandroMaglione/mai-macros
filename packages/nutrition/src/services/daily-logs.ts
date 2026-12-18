import {
  DailyLog,
  DailyLogMode,
  DateKey,
  MealEntry,
  MealId,
  PlanId,
  WaterServingCount,
  type ActiveMealPlanSelectionId,
  type Plan,
} from "../domain.ts";
import {
  Array,
  Context,
  Data,
  DateTime,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";

import { NutritionStore } from "./store.ts";
import { PlanNotFound } from "./meal-plans.ts";

const _OpenDayInput = Schema.Struct({
  dateKey: DateKey,
});

const _CreateDayInput = Schema.Struct({
  dateKey: DateKey,
  planId: PlanId,
});

const _MealMove = Schema.Struct({
  fromMealId: MealId,
  toMealId: MealId,
}).annotate({
  description:
    "Moves the day's entries in the meal fromMealId to the meal toMealId of the selected plan.",
});

const _ChangeDayPlanInput = Schema.Struct({
  dateKey: DateKey,
  planId: PlanId,
  mealMoves: Schema.optional(Schema.Array(_MealMove)),
});

const _RemoveDayInput = Schema.Struct({
  dateKey: DateKey,
});

const _SetDayModeInput = Schema.Struct({
  dateKey: DateKey,
  mode: DailyLogMode,
});

const _SetWaterServingsInput = Schema.Struct({
  dateKey: DateKey,
  waterServings: Schema.NullOr(WaterServingCount),
});

export type OpenDayInput = typeof _OpenDayInput.Encoded;

export type CreateDayInput = typeof _CreateDayInput.Encoded;

export type MealMove = typeof _MealMove.Encoded;

export type ChangeDayPlanInput = typeof _ChangeDayPlanInput.Encoded;

export type RemoveDayInput = typeof _RemoveDayInput.Encoded;

export type SetDayModeInput = typeof _SetDayModeInput.Encoded;

export type SetWaterServingsInput = typeof _SetWaterServingsInput.Encoded;

export class OpenedDay extends Data.TaggedClass("OpenedDay")<{
  readonly dailyLog: DailyLog;
  readonly plans: readonly Plan[];
  readonly selectedPlan: Plan;
}> {}

export class UnrecordedDay extends Data.TaggedClass("UnrecordedDay")<{
  readonly dateKey: DateKey;
  readonly plans: readonly Plan[];
  readonly selectedPlan: Plan;
}> {}

export type Day = OpenedDay | UnrecordedDay;

export class ChangedDayPlan extends Data.TaggedClass("ChangedDayPlan")<{
  readonly dailyLog: DailyLog;
  readonly plans: readonly Plan[];
  readonly selectedPlan: Plan;
}> {}

export class ChangedDayMode extends Data.TaggedClass("ChangedDayMode")<{
  readonly dailyLog: DailyLog;
}> {}

export class ChangedWaterServings extends Data.TaggedClass(
  "ChangedWaterServings"
)<{
  readonly dailyLog: DailyLog;
}> {}

export class RemovedDay extends Data.TaggedClass("RemovedDay")<{
  readonly day: UnrecordedDay;
  readonly dailyLog: DailyLog;
}> {}

export class NoMealPlans extends Data.TaggedError("NoMealPlans")<{
  readonly dateKey: DateKey;
}> {}

export class CannotChangeLoggedDayPlan extends Data.TaggedError(
  "CannotChangeLoggedDayPlan"
)<{
  readonly dateKey: DateKey;
}> {}

export class InvalidMealMove extends Data.TaggedError("InvalidMealMove")<{
  readonly dateKey: DateKey;
  readonly mealId: MealId;
}> {}

export class CannotRemoveLoggedDay extends Data.TaggedError(
  "CannotRemoveLoggedDay"
)<{
  readonly dateKey: DateKey;
}> {}

export class DailyLogNotFound extends Data.TaggedError("DailyLogNotFound")<{
  readonly dateKey: DateKey;
}> {}

const _findSelectedPlan = Effect.fn("DailyLogs.findSelectedPlan")(function* ({
  dateKey,
  plans,
  store,
}: {
  readonly dateKey: DateKey;
  readonly plans: readonly Plan[];
  readonly store: NutritionStore["Service"];
}) {
  const selections = yield* store.findActiveMealPlanSelectionById(
    "active-meal-plan" satisfies ActiveMealPlanSelectionId
  );

  return yield* Array.head(selections).pipe(
    Option.flatMap((selection) =>
      Array.findFirst(plans, (plan) => plan.id === selection.planId)
    ),
    Option.orElse(() => Array.last(plans)),
    Option.match({
      onNone: () =>
        new NoMealPlans({
          dateKey,
        }),
      onSome: Effect.succeed,
    })
  );
});
export const ensureDailyLog = Effect.fn("DailyLogs.ensureDailyLog")(function* ({
  dateKey,
  store,
}: {
  readonly dateKey: DateKey;
  readonly store: NutritionStore["Service"];
}) {
  const existingDailyLog = Array.head(
    yield* store.findDailyLogByDateKey(dateKey)
  );

  if (Option.isSome(existingDailyLog)) {
    return existingDailyLog.value;
  }

  const plans = yield* store.listPlans;
  const selectedPlan = yield* _findSelectedPlan({ dateKey, plans, store });

  return yield* _createDailyLog({ dateKey, planId: selectedPlan.id, store });
});

const _createDailyLog = Effect.fn("DailyLogs.createDailyLog")(function* ({
  dateKey,
  planId,
  store,
}: {
  readonly dateKey: DateKey;
  readonly planId: PlanId;
  readonly store: NutritionStore["Service"];
}) {
  const now = DateTime.toEpochMillis(yield* DateTime.now);
  const dailyLog = yield* Schema.decodeEffect(DailyLog)({
    dateKey,
    planId,
    createdAt: now,
    updatedAt: now,
  });

  yield* store.upsertDailyLog(dailyLog);

  return dailyLog;
});

export class DailyLogs extends Context.Service<DailyLogs>()("DailyLogs", {
  make: Effect.gen(function* () {
    const store = yield* NutritionStore;
    const findSelectedPlan = ({
      dateKey,
      plans,
    }: {
      readonly dateKey: DateKey;
      readonly plans: readonly Plan[];
    }) => _findSelectedPlan({ dateKey, plans, store });
    const open = Effect.fn("DailyLogs.open")(function* ({
      input,
    }: {
      readonly input: OpenDayInput;
    }) {
      const decodedInput = yield* Schema.decodeEffect(_OpenDayInput)(input);
      const plans = yield* store.listPlans;

      if (!Array.isReadonlyArrayNonEmpty(plans)) {
        return yield* new NoMealPlans({
          dateKey: decodedInput.dateKey,
        });
      }

      const dailyLogs = yield* store.findDailyLogByDateKey(
        decodedInput.dateKey
      );
      const existingDailyLog = Array.head(dailyLogs);

      const openedDay = existingDailyLog.pipe(
        Option.flatMap((dailyLog) =>
          Array.findFirst(plans, (plan) => plan.id === dailyLog.planId).pipe(
            Option.map(
              (selectedPlan) =>
                new OpenedDay({
                  dailyLog,
                  plans,
                  selectedPlan,
                })
            )
          )
        ),
        Option.getOrNull
      );

      if (openedDay !== null) {
        return openedDay;
      }

      const selectedPlan = yield* findSelectedPlan({
        dateKey: decodedInput.dateKey,
        plans,
      });

      return new UnrecordedDay({
        dateKey: decodedInput.dateKey,
        plans,
        selectedPlan,
      });
    });
    const create = Effect.fn("DailyLogs.create")(function* ({
      input,
    }: {
      readonly input: CreateDayInput;
    }) {
      const decodedInput = yield* Schema.decodeEffect(_CreateDayInput)(input);
      const plans = yield* store.findPlanById(decodedInput.planId);

      return yield* Array.head(plans).pipe(
        Option.match({
          onNone: () =>
            new PlanNotFound({
              planId: decodedInput.planId,
            }),
          onSome: (selectedPlan) =>
            Effect.gen(function* () {
              const allPlans = yield* store.listPlans;
              const dailyLogs = yield* store.findDailyLogByDateKey(
                decodedInput.dateKey
              );
              const existingDailyLog = Array.head(dailyLogs);
              const dailyLog = yield* existingDailyLog.pipe(
                Option.match({
                  onNone: () =>
                    Effect.gen(function* () {
                      const now = DateTime.toEpochMillis(yield* DateTime.now);

                      return yield* Schema.decodeEffect(DailyLog)({
                        dateKey: decodedInput.dateKey,
                        planId: selectedPlan.id,
                        createdAt: now,
                        updatedAt: now,
                      });
                    }),
                  onSome: Effect.succeed,
                })
              );
              const openedPlan = yield* Array.findFirst(
                allPlans,
                (plan) => plan.id === dailyLog.planId
              ).pipe(
                Option.match({
                  onNone: () =>
                    new PlanNotFound({
                      planId: dailyLog.planId,
                    }),
                  onSome: Effect.succeed,
                })
              );

              yield* store.upsertDailyLog(dailyLog);

              return new OpenedDay({
                dailyLog,
                plans: allPlans,
                selectedPlan: openedPlan,
              });
            }),
        })
      );
    });

    return {
      open,

      create,

      remove: Effect.fn("DailyLogs.remove")(function* ({
        input,
      }: {
        readonly input: RemoveDayInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(_RemoveDayInput)(input);
        const dailyLogs = yield* store.findDailyLogByDateKey(
          decodedInput.dateKey
        );
        const dailyLog = yield* Array.head(dailyLogs).pipe(
          Option.match({
            onNone: () =>
              new DailyLogNotFound({
                dateKey: decodedInput.dateKey,
              }),
            onSome: Effect.succeed,
          })
        );
        const mealEntryCount = yield* store.countMealEntriesByDate(
          decodedInput.dateKey
        );

        if (mealEntryCount > 0 || dailyLog.waterServings !== null) {
          return yield* new CannotRemoveLoggedDay({
            dateKey: decodedInput.dateKey,
          });
        }

        yield* store.deleteDailyLog(decodedInput.dateKey);

        const plans = yield* store.listPlans;

        if (!Array.isReadonlyArrayNonEmpty(plans)) {
          return yield* new NoMealPlans({
            dateKey: decodedInput.dateKey,
          });
        }

        const selectedPlan = yield* findSelectedPlan({
          dateKey: decodedInput.dateKey,
          plans,
        });

        return new RemovedDay({
          dailyLog,
          day: new UnrecordedDay({
            dateKey: decodedInput.dateKey,
            plans,
            selectedPlan,
          }),
        });
      }),

      openOrCreate: Effect.fn("DailyLogs.openOrCreate")(function* ({
        input,
      }: {
        readonly input: OpenDayInput;
      }) {
        const day = yield* open({
          input,
        });

        if (day._tag === "OpenedDay") {
          return day;
        }

        return yield* create({
          input: {
            dateKey: day.dateKey,
            planId: day.selectedPlan.id,
          },
        });
      }),

      setMode: Effect.fn("DailyLogs.setMode")(function* ({
        input,
      }: {
        readonly input: SetDayModeInput;
      }) {
        const decodedInput =
          yield* Schema.decodeEffect(_SetDayModeInput)(input);
        const dailyLog = yield* ensureDailyLog({
          dateKey: decodedInput.dateKey,
          store,
        });
        const now = DateTime.toEpochMillis(yield* DateTime.now);
        const updatedDailyLog = yield* Schema.encodeEffect(DailyLog)(
          dailyLog
        ).pipe(
          Effect.flatMap((encodedDailyLog) =>
            Schema.decodeEffect(DailyLog)({
              ...encodedDailyLog,
              mode: decodedInput.mode,
              updatedAt: now,
            })
          )
        );

        yield* store.upsertDailyLog(updatedDailyLog);

        return new ChangedDayMode({
          dailyLog: updatedDailyLog,
        });
      }),

      setWaterServings: Effect.fn("DailyLogs.setWaterServings")(function* ({
        input,
      }: {
        readonly input: SetWaterServingsInput;
      }) {
        const decodedInput = yield* Schema.decodeEffect(_SetWaterServingsInput)(
          input
        );
        const dailyLog = yield* ensureDailyLog({
          dateKey: decodedInput.dateKey,
          store,
        });
        const now = DateTime.toEpochMillis(yield* DateTime.now);
        const updatedDailyLog = yield* Schema.encodeEffect(DailyLog)(
          dailyLog
        ).pipe(
          Effect.flatMap((encodedDailyLog) =>
            Schema.decodeEffect(DailyLog)({
              ...encodedDailyLog,
              updatedAt: now,
              waterServings: decodedInput.waterServings,
            })
          )
        );

        yield* store.upsertDailyLog(updatedDailyLog);

        return new ChangedWaterServings({
          dailyLog: updatedDailyLog,
        });
      }),

      changePlan: Effect.fn("DailyLogs.changePlan")(function* ({
        input,
      }: {
        readonly input: ChangeDayPlanInput;
      }) {
        const decodedInput =
          yield* Schema.decodeEffect(_ChangeDayPlanInput)(input);

        const plans = yield* store.findPlanById(decodedInput.planId);

        return yield* Array.head(plans).pipe(
          Option.match({
            onNone: () =>
              new PlanNotFound({
                planId: decodedInput.planId,
              }),
            onSome: (selectedPlan) =>
              Effect.gen(function* () {
                const allPlans = yield* store.listPlans;
                const dailyLogs = yield* store.findDailyLogByDateKey(
                  decodedInput.dateKey
                );
                const existingDailyLog = Array.head(dailyLogs);

                if (Option.isNone(existingDailyLog)) {
                  return new ChangedDayPlan({
                    dailyLog: yield* _createDailyLog({
                      dateKey: decodedInput.dateKey,
                      planId: selectedPlan.id,
                      store,
                    }),
                    plans: allPlans,
                    selectedPlan,
                  });
                }

                const dailyLog = existingDailyLog.value;
                const changesExistingPlan = dailyLog.planId !== selectedPlan.id;
                const mealMoves = decodedInput.mealMoves ?? [];
                const inSelectedPlan = (mealId: MealId) =>
                  selectedPlan.meals.some((meal) => meal.id === mealId);
                const invalidMove = mealMoves.find(
                  (move, index) =>
                    !inSelectedPlan(move.toMealId) ||
                    mealMoves.findIndex(
                      (candidate) => candidate.fromMealId === move.fromMealId
                    ) !== index
                );

                if (invalidMove !== undefined) {
                  return yield* new InvalidMealMove({
                    dateKey: decodedInput.dateKey,
                    mealId: invalidMove.toMealId,
                  });
                }

                const entries = yield* store.findMealEntriesByDate(
                  decodedInput.dateKey
                );
                const placedEntries = entries.map((entry) => ({
                  entry,
                  mealId:
                    mealMoves.find((move) => move.fromMealId === entry.mealId)
                      ?.toMealId ?? entry.mealId,
                }));
                const checksPlacement =
                  changesExistingPlan ||
                  Array.isReadonlyArrayNonEmpty(mealMoves);

                if (
                  checksPlacement &&
                  placedEntries.some(({ mealId }) => !inSelectedPlan(mealId))
                ) {
                  return yield* new CannotChangeLoggedDayPlan({
                    dateKey: decodedInput.dateKey,
                  });
                }

                const now = DateTime.toEpochMillis(yield* DateTime.now);
                const movedEntries = yield* Effect.forEach(
                  placedEntries.filter(
                    ({ entry, mealId }) => entry.mealId !== mealId
                  ),
                  ({ entry, mealId }) =>
                    Schema.encodeEffect(MealEntry)(entry).pipe(
                      Effect.flatMap((encodedEntry) =>
                        Schema.decodeEffect(MealEntry)({
                          ...encodedEntry,
                          mealId,
                          updatedAt: now,
                        })
                      )
                    )
                );
                const updatedDailyLog = yield* Schema.encodeEffect(DailyLog)(
                  dailyLog
                ).pipe(
                  Effect.flatMap((encodedDailyLog) =>
                    Schema.decodeEffect(DailyLog)({
                      ...encodedDailyLog,
                      planId: selectedPlan.id,
                      updatedAt: now,
                    })
                  )
                );

                yield* store.upsertDailyLog(updatedDailyLog);
                if (Array.isReadonlyArrayNonEmpty(movedEntries)) {
                  yield* store.upsertMealEntries(movedEntries);
                }

                return new ChangedDayPlan({
                  dailyLog: updatedDailyLog,
                  plans: allPlans,
                  selectedPlan,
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

export const DailyLogsInputSchemas = {
  open: _OpenDayInput,
  create: _CreateDayInput,
  remove: _RemoveDayInput,
  openOrCreate: _OpenDayInput,
  setMode: _SetDayModeInput,
  setWaterServings: _SetWaterServingsInput,
  changePlan: _ChangeDayPlanInput,
};
