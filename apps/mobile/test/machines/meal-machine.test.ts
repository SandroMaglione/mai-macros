import { describe, expect, it } from "@effect/vitest";
import { FoodSearchMachine } from "@mai/machines";
import { DailyLogs, Domain, Foods, MealEntries, Store } from "@mai/nutrition";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import {
  Array,
  DateTime,
  Effect,
  Layer,
  Option,
  Queue,
  Schema,
  Stream,
} from "effect";
import type { Href } from "expo-router";

import { todayDateKey } from "@/lib/date-keys";
import {
  MealEvents,
  MealLoaderMachine,
  MealLoaderStates,
  MealMachine,
  MealStates,
  type MealData,
} from "@/machines/meal-machine";
import { DataChanges } from "@/machines/services/data-changes";
import { Navigation } from "@/machines/services/navigation";

import {
  breakfastMealId,
  dinnerMealId,
  makeCatalogMealEntry,
  makeFood,
  makeOpenedDay,
  makeUnrecordedDay,
  pastDateKey,
} from "./meal-entry-machine-fixtures.ts";

const eggsId = "11111111-1111-4111-8111-111111111111";
const appleId = "22222222-2222-4222-8222-222222222222";

const _fixtures = Effect.gen(function* () {
  const eggs = yield* makeFood({ id: eggsId, name: "Eggs" });
  const apple = yield* makeFood({ id: appleId, name: "Apple" });
  const latestQuantity = yield* Schema.decodeUnknownEffect(
    Domain.LoggedFoodQuantity
  )({ _tag: "MeasuredFoodQuantity", amount: 80, unit: "g" });
  const latestUsedAt = yield* Effect.fromOption(DateTime.make(500));
  const data: MealData = {
    dateKey: pastDateKey,
    foods: [apple, eggs],
    foodUsage: [
      {
        foodId: eggs.id,
        latestQuantity,
        latestUsedAt,
        meals: [
          {
            latestQuantity,
            latestQuantityAccuracy: "estimated",
            latestUsedAt,
            mealId: breakfastMealId,
          },
        ],
      },
    ],
    initialFoodId: null,
    meal: breakfastMealId,
    mealEntries: [],
    mealLabel: "Breakfast",
  };

  return { apple, data, eggs };
});

const _loaderLayer = ({
  day,
}: {
  readonly day: Effect.Effect<
    DailyLogs.Day,
    DailyLogs.NoMealPlans | Store.NutritionStoreError
  >;
}) =>
  Layer.provideMerge(
    NutritionViews.NutritionViews.layer,
    Layer.mergeAll(
      Layer.mock(DailyLogs.DailyLogs, {
        open: () => day,
      }),
      Layer.mock(Foods.Foods, {
        list: () =>
          Effect.orDie(makeFood({ id: eggsId, name: "Eggs" })).pipe(
            Effect.map((food) => [food])
          ),
      }),
      Layer.mock(MealEntries.MealEntries, {
        listFoodUsage: () => Effect.succeed([]),
        listForDay: () => Effect.succeed([]),
        listRepeatSuggestions: () => Effect.succeed([]),
      }),
      Layer.mock(Navigation, {}),
      Layer.mock(NutritionReports.NutritionReports, {})
    )
  );

const _quietViews = Layer.mergeAll(
  Layer.mock(NutritionViews.NutritionViews, {}),
  Layer.succeed(DataChanges, { changes: Stream.never })
);

const _mealViews = ({
  foods,
  foodUsage,
}: {
  readonly foods: readonly Domain.Food[];
  readonly foodUsage: MealData["foodUsage"];
}) =>
  Layer.mergeAll(
    Layer.mock(NutritionViews.NutritionViews, {
      mealLogging: () =>
        Effect.map(Effect.orDie(makeOpenedDay(pastDateKey)), (day) => ({
          day,
          foods: [...foods],
          foodUsage: [...foodUsage],
          repeats: [],
        })),
    }),
    Layer.succeed(DataChanges, { changes: Stream.never })
  );

const _replaced = () => {
  const replaced: Href[] = [];
  const layer = Layer.mock(Navigation, {
    replace: (href) => Effect.sync(() => replaced.push(href)),
  });

  return { layer, replaced };
};

describe("MealLoaderMachine", () => {
  it.live("loads the meal label, foods and usage for a recorded day", () =>
    Effect.gen(function* () {
      const loader = yield* LocalMachine.start(MealLoaderMachine, {
        dateKey: pastDateKey,
        foodId: null,
        meal: dinnerMealId,
      });
      const ready = yield* Machine.waitFor(loader, ({ state }) =>
        MealLoaderStates.matches(state, "Ready")
      );

      expect(
        Option.map(MealLoaderStates.get(ready.state, "Ready"), ({ data }) => ({
          dateKey: data.dateKey,
          foods: data.foods.map(({ id }) => id),
          mealLabel: data.mealLabel,
        }))
      ).toEqual(
        Option.some({
          dateKey: pastDateKey,
          foods: [eggsId],
          mealLabel: "Dinner",
        })
      );
    }).pipe(
      Effect.provide(
        _loaderLayer({ day: Effect.orDie(makeOpenedDay(pastDateKey)) })
      ),
      Effect.scoped
    )
  );

  it.live(
    "loads an unrecorded day without creating it and keeps the food to start with",
    () =>
      Effect.gen(function* () {
        const today = Domain.DateKey.make(todayDateKey());
        const opened: string[] = [];
        const loader = yield* LocalMachine.start(MealLoaderMachine, {
          dateKey: today,
          foodId: Domain.FoodId.make(eggsId),
          meal: breakfastMealId,
        }).pipe(
          Effect.provide(
            Layer.provideMerge(
              NutritionViews.NutritionViews.layer,
              Layer.mergeAll(
                Layer.mock(DailyLogs.DailyLogs, {
                  open: ({ input }) =>
                    Effect.sync(() => opened.push(input.dateKey)).pipe(
                      Effect.andThen(Effect.orDie(makeUnrecordedDay(today)))
                    ),
                  openOrCreate: () =>
                    Effect.die("viewing a day must not create it"),
                }),
                Layer.mock(Foods.Foods, { list: () => Effect.succeed([]) }),
                Layer.mock(MealEntries.MealEntries, {
                  listFoodUsage: () => Effect.succeed([]),
                  listForDay: () => Effect.succeed([]),
                  listRepeatSuggestions: () => Effect.succeed([]),
                }),
                Layer.mock(Navigation, {}),
                Layer.mock(NutritionReports.NutritionReports, {})
              )
            )
          )
        );

        const ready = yield* Machine.waitFor(loader, ({ state }) =>
          MealLoaderStates.matches(state, "Ready")
        );

        expect(opened).toEqual([today]);
        expect(
          Option.map(
            MealLoaderStates.get(ready.state, "Ready"),
            ({ data }) => ({
              initialFoodId: data.initialFoodId,
              mealEntries: data.mealEntries,
              mealLabel: data.mealLabel,
            })
          )
        ).toEqual(
          Option.some({
            initialFoodId: eggsId,
            mealEntries: [],
            mealLabel: "Breakfast",
          })
        );
      }).pipe(Effect.scoped)
  );

  it.live("explains unknown meals and load failures", () =>
    Effect.gen(function* () {
      const message = ({
        layer,
        meal,
      }: {
        readonly layer: Layer.Layer<
          | DailyLogs.DailyLogs
          | Foods.Foods
          | MealEntries.MealEntries
          | NutritionViews.NutritionViews
          | Navigation
        >;
        readonly meal: Domain.MealId;
      }) =>
        Effect.gen(function* () {
          const loader = yield* LocalMachine.start(MealLoaderMachine, {
            dateKey: pastDateKey,
            foodId: null,
            meal,
          });
          const failed = yield* Machine.waitFor(loader, ({ state }) =>
            MealLoaderStates.matches(state, "Failed")
          );

          return Option.map(
            MealLoaderStates.get(failed.state, "Failed"),
            (state) => state.message
          );
        }).pipe(Effect.provide(layer), Effect.scoped);

      expect(
        yield* message({
          layer: _loaderLayer({
            day: Effect.orDie(makeOpenedDay(pastDateKey)),
          }),
          meal: Domain.MealId.make("snack"),
        })
      ).toEqual(Option.some("Could not find this meal."));
      expect(
        yield* message({
          layer: _loaderLayer({
            day: Effect.fail(
              new Store.NutritionStoreError({ cause: "database unavailable" })
            ),
          }),
          meal: breakfastMealId,
        })
      ).toEqual(Option.some("Could not load this meal."));
    })
  );

  it.live("redirects to plan creation when there are no meal plans", () =>
    Effect.gen(function* () {
      const navigation = _replaced();
      const loader = yield* LocalMachine.start(MealLoaderMachine, {
        dateKey: pastDateKey,
        foodId: null,
        meal: breakfastMealId,
      }).pipe(Effect.provide(navigation.layer));

      yield* Machine.waitFor(loader, ({ state }) =>
        MealLoaderStates.matches(state, "Redirected")
      );
      expect(navigation.replaced).toEqual([
        { pathname: "/plans/new", params: { dateKey: pastDateKey } },
      ]);
    }).pipe(
      Effect.provide(
        _loaderLayer({
          day: Effect.fail(new DailyLogs.NoMealPlans({ dateKey: pastDateKey })),
        })
      ),
      Effect.scoped
    )
  );
});

describe("MealMachine", () => {
  it.effect("plans food selection, quantity edits and submission", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const trace = yield* MachineTest.run(MealMachine, {
        input: data,
        events: [
          MealEvents.Submit(),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: null,
            selection: "firstMatching",
          }),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: eggs,
            selection: "explicit",
          }),
          MealEvents.ChangeAccuracy({ accuracy: "estimated" }),
          MealEvents.SelectMeasurementUnit({ unit: "ml" }),
          MealEvents.SelectPortion({
            portionId: Domain.FoodPortionId.make(
              "33333333-3333-4333-8333-333333333333"
            ),
          }),
          MealEvents.ClearSelectedFood(),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: eggs,
            selection: "firstMatching",
          }),
          MealEvents.ChangeQuantity({ quantityAmount: " " }),
          MealEvents.Submit(),
          MealEvents.ChangeQuantity({ quantityAmount: "150" }),
          MealEvents.Submit(),
        ],
      });

      yield* MachineTest.verify(MealMachine, trace);
      expect(trace.final.value.quantityAmount).toBe("150");
      expect(trace.final.value.quantityAccuracy).toBe("estimated");
      expect(trace.steps[2]?.after.value).toMatchObject({
        portionId: null,
        quantityAmount: "80",
        quantityUnit: "g",
      });
      expect(trace.steps[7]?.after.value.portionId).not.toBeNull();
      expect(
        MealStates.matches(trace.final, "Logging.Quantity.Submitting")
      ).toBe(true);
      expect(
        trace.steps.map(({ after }) =>
          MealStates.matches(after, "Logging.Quantity")
        )
      ).toEqual([
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
        true,
        true,
        true,
        true,
      ]);

      const quickAddTrace = yield* MachineTest.run(MealMachine, {
        input: data,
        events: [MealEvents.QuickAdd({ food: eggs })],
      });
      const initialFoodTrace = yield* MachineTest.run(MealMachine, {
        input: { ...data, initialFoodId: eggs.id },
        events: [],
      });

      yield* MachineTest.verify(MealMachine, quickAddTrace);
      expect(
        MealStates.matches(quickAddTrace.final, "Logging.QuickAdding")
      ).toBe(true);
      expect(
        MealStates.matches(initialFoodTrace.final, "Logging.Quantity")
      ).toBe(true);
      expect(initialFoodTrace.final.value).toMatchObject({
        quantityAmount: "80",
        quantityUnit: "g",
      });

      const coverage = MachineTest.coverage(MealMachine, [
        trace,
        quickAddTrace,
        initialFoodTrace,
      ]);

      expect(
        coverage.transitions.definitions.misses.filter(
          ({ trigger }) => trigger.type !== "invoke"
        )
      ).toEqual([]);
    })
  );

  it.live(
    "keeps the typed quantity when another device changes the server's data",
    () =>
      Effect.gen(function* () {
        const { data, eggs } = yield* _fixtures;
        const banana = yield* makeFood({
          id: "33333333-3333-4333-8333-333333333333",
          name: "Banana",
        });
        const changes = yield* Queue.unbounded<void>();
        const views = Layer.mergeAll(
          Layer.mock(NutritionViews.NutritionViews, {
            mealLogging: () =>
              Effect.gen(function* () {
                const day = yield* Effect.orDie(makeOpenedDay(pastDateKey));
                return {
                  day,
                  foods: [...data.foods, banana],
                  foodUsage: [...data.foodUsage],
                  repeats: [],
                };
              }),
          }),
          Layer.succeed(DataChanges, { changes: Stream.fromQueue(changes) })
        );
        const machine = yield* LocalMachine.start(MealMachine, data).pipe(
          Effect.provide(
            Layer.mergeAll(
              views,
              _replaced().layer,
              Layer.mock(MealEntries.MealEntries, {
                listForDay: () => Effect.succeed([]),
              })
            )
          )
        );
        const foodSearch = yield* Effect.flatMap(
          machine.child(FoodSearchMachine.FoodSearchChild),
          Effect.fromOption
        );

        yield* foodSearch.send(
          FoodSearchMachine.FoodSearchEvents.SelectFood({ foodId: eggs.id })
        );
        yield* Machine.waitFor(machine, ({ state }) =>
          MealStates.matches(state, "Logging.Quantity.Entering")
        );
        yield* machine.send(
          MealEvents.ChangeQuantity({ quantityAmount: "15" })
        );
        yield* Queue.offer(changes, undefined);
        const refreshed = yield* Machine.waitFor(machine, ({ state }) =>
          state.value.foods.some((food) => food.id === banana.id)
        );

        expect(
          MealStates.matches(refreshed.state, "Logging.Quantity.Entering")
        ).toBe(true);
        expect(refreshed.state.value.quantityAmount).toBe("15");

        const search = yield* foodSearch.state;
        expect(search.value.matchingFoods.map(({ id }) => id)).toContain(
          banana.id
        );
      }).pipe(Effect.scoped)
  );

  it.live(
    "selects a food through the search child, adds it and stays on the meal with the new item",
    () =>
      Effect.gen(function* () {
        const { data, eggs } = yield* _fixtures;
        const navigation = _replaced();
        const created: MealEntries.CreateMealEntryInput[] = [];
        const entry = yield* makeCatalogMealEntry({
          dateKey: pastDateKey,
          foodId: eggs.id,
          id: "44444444-4444-4444-8444-444444444444",
          mealId: breakfastMealId,
        });
        const machine = yield* LocalMachine.start(MealMachine, data).pipe(
          Effect.provide(
            Layer.mergeAll(
              _mealViews({ foods: data.foods, foodUsage: data.foodUsage }),
              navigation.layer,
              Layer.mock(MealEntries.MealEntries, {
                create: ({ input }) =>
                  Effect.sync(() => {
                    created.push(input);

                    return new MealEntries.CreatedMealEntry({
                      mealEntry: entry,
                    });
                  }),
                listForDay: () =>
                  Effect.sync(() =>
                    Array.isReadonlyArrayNonEmpty(created) ? [entry] : []
                  ),
              })
            )
          )
        );
        const foodSearch = yield* Effect.flatMap(
          machine.child(FoodSearchMachine.FoodSearchChild),
          Effect.fromOption
        );
        const search = yield* foodSearch.state;

        expect(search.value.matchingFoods.map(({ id }) => id)).toEqual([
          eggs.id,
          appleId,
        ]);

        yield* foodSearch.send(
          FoodSearchMachine.FoodSearchEvents.SelectFood({ foodId: eggs.id })
        );
        yield* Machine.waitFor(machine, ({ state }) =>
          MealStates.matches(state, "Logging.Quantity.Entering")
        );
        yield* machine.send(
          MealEvents.ChangeQuantity({ quantityAmount: "150" })
        );
        yield* machine.send(MealEvents.Submit());
        const added = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            state.value.confirmation !== null &&
            MealStates.matches(state, "Logging.SelectingFood")
        );

        expect(created).toEqual([
          {
            dateKey: pastDateKey,
            foodId: eggs.id,
            mealId: breakfastMealId,
            quantity: {
              _tag: "MeasuredFoodQuantity",
              amount: "150",
              unit: "g",
            },
            quantityAccuracy: "unspecified",
          },
        ]);
        expect(added.state.value).toMatchObject({
          confirmation: "Added Eggs",
          quantityAccuracy: "unspecified",
          quantityAmount: "",
        });
        expect(added.state.value.mealEntries.map(({ id }) => id)).toEqual([
          entry.id,
        ]);
        expect(navigation.replaced).toEqual([]);

        const cleared = yield* Machine.waitFor(
          foodSearch,
          ({ state }) => state.value.selectedFoodId === null
        );

        expect(cleared.state.value.selectedFoodId).toBeNull();
      }).pipe(Effect.scoped)
  );

  it.live("shows a notice when the meal entry cannot be created", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const machine = yield* LocalMachine.start(MealMachine, data).pipe(
        Effect.provide(
          Layer.mergeAll(
            _quietViews,
            _replaced().layer,
            Layer.mock(MealEntries.MealEntries, {
              create: () =>
                Effect.fail(new MealEntries.FoodNotFound({ foodId: eggs.id })),
            })
          )
        )
      );

      yield* machine.send(
        FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
          food: eggs,
          selection: "explicit",
        })
      );
      yield* machine.send(MealEvents.Submit());

      const failed = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.notice !== null
      );

      expect(failed.state.value.notice).toBe(
        "Could not find that food. Pick another food and try again."
      );
      expect(
        MealStates.matches(failed.state, "Logging.Quantity.Entering")
      ).toBe(true);
    }).pipe(Effect.scoped)
  );

  it.live("clears the child selection when returning to food search", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const machine = yield* LocalMachine.start(MealMachine, data).pipe(
        Effect.provide(_replaced().layer),
        Effect.provide(
          Layer.merge(_quietViews, Layer.mock(MealEntries.MealEntries, {}))
        )
      );
      const foodSearch = yield* Effect.flatMap(
        machine.child(FoodSearchMachine.FoodSearchChild),
        Effect.fromOption
      );

      yield* foodSearch.send(
        FoodSearchMachine.FoodSearchEvents.SelectFood({ foodId: eggs.id })
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        MealStates.matches(state, "Logging.Quantity.Entering")
      );
      yield* machine.send(MealEvents.ClearSelectedFood());
      yield* Machine.waitFor(machine, ({ state }) =>
        MealStates.matches(state, "Logging.SelectingFood")
      );

      const search = yield* Machine.waitFor(
        foodSearch,
        ({ state }) => state.value.selectedFoodId === null
      );

      expect(search.state.value.selectedFoodId).toBeNull();
    }).pipe(Effect.scoped)
  );

  it.live(
    "quick adds a recent food at its last amount and accuracy and stays on the screen",
    () =>
      Effect.gen(function* () {
        const { data, eggs } = yield* _fixtures;
        const navigation = _replaced();
        const created: MealEntries.CreateMealEntryInput[] = [];
        const entry = yield* makeCatalogMealEntry({
          dateKey: pastDateKey,
          foodId: eggs.id,
          id: "44444444-4444-4444-8444-444444444444",
          mealId: breakfastMealId,
        });
        const machine = yield* LocalMachine.start(MealMachine, data).pipe(
          Effect.provide(
            Layer.mergeAll(
              _mealViews({ foods: data.foods, foodUsage: data.foodUsage }),
              navigation.layer,
              Layer.mock(MealEntries.MealEntries, {
                create: ({ input }) =>
                  Effect.sync(() => {
                    created.push(input);

                    return new MealEntries.CreatedMealEntry({
                      mealEntry: entry,
                    });
                  }),
                listForDay: () => Effect.succeed([entry]),
              })
            )
          )
        );

        yield* machine.send(MealEvents.QuickAdd({ food: eggs }));
        const added = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            state.value.confirmation !== null &&
            MealStates.matches(state, "Logging.SelectingFood")
        );

        expect(created).toEqual([
          {
            dateKey: pastDateKey,
            foodId: eggs.id,
            mealId: breakfastMealId,
            quantity: { _tag: "MeasuredFoodQuantity", amount: "80", unit: "g" },
            quantityAccuracy: "estimated",
          },
        ]);
        expect(added.state.value.addedFoodIds).toEqual([eggs.id]);
        expect(added.state.value.confirmation).toBe("Added Eggs, 80 g");
        expect(added.state.value.mealEntries.map(({ id }) => id)).toEqual([
          entry.id,
        ]);
        expect(navigation.replaced).toEqual([]);
      }).pipe(Effect.scoped)
  );

  it.live("does not quick add a food never logged in this meal", () =>
    Effect.gen(function* () {
      const { apple, data } = yield* _fixtures;

      expect(
        yield* Machine.can(
          MealMachine,
          (yield* MachineTest.run(MealMachine, {
            input: data,
            events: [],
          })).final,
          MealEvents.QuickAdd({ food: apple })
        )
      ).toBe(false);
    })
  );
});
