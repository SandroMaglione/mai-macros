import { describe, expect, it } from "@effect/vitest";
import { FoodSearchMachine } from "@mai/machines";
import { DailyLogs, Domain, Foods, MealEntries, Store } from "@mai/nutrition";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { DateTime, Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import type { Href } from "expo-router";

import { todayDateKey } from "@/lib/date-keys";
import {
  AddMealFoodEvents,
  AddMealFoodLoaderMachine,
  AddMealFoodLoaderStates,
  AddMealFoodMachine,
  AddMealFoodStates,
  type AddMealFoodData,
} from "@/machines/add-meal-food-machine";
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
  const previousEntry = yield* makeCatalogMealEntry({
    dateKey: Domain.DateKey.make("2026-01-14"),
    foodId: eggs.id,
    id: "77777777-7777-4777-8777-777777777777",
    mealId: breakfastMealId,
  });
  const data: AddMealFoodData = {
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
    mealLabel: "Breakfast",
    repeat: {
      mealId: breakfastMealId,
      previous: {
        dateKey: previousEntry.dateKey,
        entries: [previousEntry],
        mealName: "Breakfast",
      },
      usual: null,
    },
  };

  return { apple, data, eggs, previousEntry };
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

const _replaced = () => {
  const replaced: Href[] = [];
  const layer = Layer.mock(Navigation, {
    replace: (href) => Effect.sync(() => replaced.push(href)),
  });

  return { layer, replaced };
};

describe("AddMealFoodLoaderMachine", () => {
  it.live("loads the meal label, foods and usage for a recorded day", () =>
    Effect.gen(function* () {
      const loader = yield* LocalMachine.start(AddMealFoodLoaderMachine, {
        dateKey: pastDateKey,
        foodId: null,
        meal: dinnerMealId,
      });
      const ready = yield* Machine.waitFor(loader, ({ state }) =>
        AddMealFoodLoaderStates.matches(state, "Ready")
      );

      expect(
        Option.map(
          AddMealFoodLoaderStates.get(ready.state, "Ready"),
          ({ data }) => ({
            dateKey: data.dateKey,
            foods: data.foods.map(({ id }) => id),
            mealLabel: data.mealLabel,
          })
        )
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
        const loader = yield* LocalMachine.start(AddMealFoodLoaderMachine, {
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
                  listRepeatSuggestions: () => Effect.succeed([]),
                }),
                Layer.mock(Navigation, {}),
                Layer.mock(NutritionReports.NutritionReports, {})
              )
            )
          )
        );

        const ready = yield* Machine.waitFor(loader, ({ state }) =>
          AddMealFoodLoaderStates.matches(state, "Ready")
        );

        expect(opened).toEqual([today]);
        expect(
          Option.map(
            AddMealFoodLoaderStates.get(ready.state, "Ready"),
            ({ data }) => ({
              initialFoodId: data.initialFoodId,
              mealLabel: data.mealLabel,
              repeat: data.repeat,
            })
          )
        ).toEqual(
          Option.some({
            initialFoodId: eggsId,
            mealLabel: "Breakfast",
            repeat: null,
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
          const loader = yield* LocalMachine.start(AddMealFoodLoaderMachine, {
            dateKey: pastDateKey,
            foodId: null,
            meal,
          });
          const failed = yield* Machine.waitFor(loader, ({ state }) =>
            AddMealFoodLoaderStates.matches(state, "Failed")
          );

          return Option.map(
            AddMealFoodLoaderStates.get(failed.state, "Failed"),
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
      const loader = yield* LocalMachine.start(AddMealFoodLoaderMachine, {
        dateKey: pastDateKey,
        foodId: null,
        meal: breakfastMealId,
      }).pipe(Effect.provide(navigation.layer));

      yield* Machine.waitFor(loader, ({ state }) =>
        AddMealFoodLoaderStates.matches(state, "Redirected")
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

describe("AddMealFoodMachine", () => {
  it.effect("plans food selection, quantity edits and submission", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const trace = yield* MachineTest.run(AddMealFoodMachine, {
        input: data,
        events: [
          AddMealFoodEvents.Submit(),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: null,
            selection: "firstMatching",
          }),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: eggs,
            selection: "explicit",
          }),
          AddMealFoodEvents.ChangeAccuracy({ accuracy: "estimated" }),
          AddMealFoodEvents.SelectMeasurementUnit({ unit: "ml" }),
          AddMealFoodEvents.SelectPortion({
            portionId: Domain.FoodPortionId.make(
              "33333333-3333-4333-8333-333333333333"
            ),
          }),
          AddMealFoodEvents.ClearSelectedFood(),
          FoodSearchMachine.FoodSearchParentEvents.FoodSearchSelected({
            food: eggs,
            selection: "firstMatching",
          }),
          AddMealFoodEvents.ChangeQuantity({ quantityAmount: " " }),
          AddMealFoodEvents.Submit(),
          AddMealFoodEvents.ChangeQuantity({ quantityAmount: "150" }),
          AddMealFoodEvents.Submit(),
        ],
      });

      yield* MachineTest.verify(AddMealFoodMachine, trace);
      expect(trace.final.value.quantityAmount).toBe("150");
      expect(trace.final.value.quantityAccuracy).toBe("estimated");
      expect(trace.steps[2]?.after.value).toMatchObject({
        portionId: null,
        quantityAmount: "80",
        quantityUnit: "g",
      });
      expect(trace.steps[7]?.after.value.portionId).not.toBeNull();
      expect(
        AddMealFoodStates.matches(trace.final, "Logging.Quantity.Submitting")
      ).toBe(true);
      expect(
        trace.steps.map(({ after }) =>
          AddMealFoodStates.matches(after, "Logging.Quantity")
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

      const quickAddTrace = yield* MachineTest.run(AddMealFoodMachine, {
        input: data,
        events: [AddMealFoodEvents.QuickAdd({ food: eggs })],
      });
      const repeatTrace = yield* MachineTest.run(AddMealFoodMachine, {
        input: data,
        events: [AddMealFoodEvents.RepeatMeal({ source: "previous" })],
      });
      const initialFoodTrace = yield* MachineTest.run(AddMealFoodMachine, {
        input: { ...data, initialFoodId: eggs.id },
        events: [],
      });

      yield* MachineTest.verify(AddMealFoodMachine, quickAddTrace);
      yield* MachineTest.verify(AddMealFoodMachine, repeatTrace);
      expect(
        AddMealFoodStates.matches(quickAddTrace.final, "Logging.QuickAdding")
      ).toBe(true);
      expect(
        AddMealFoodStates.matches(repeatTrace.final, "Logging.Repeating")
      ).toBe(true);
      expect(
        AddMealFoodStates.matches(initialFoodTrace.final, "Logging.Quantity")
      ).toBe(true);
      expect(initialFoodTrace.final.value).toMatchObject({
        quantityAmount: "80",
        quantityUnit: "g",
      });

      const coverage = MachineTest.coverage(AddMealFoodMachine, [
        trace,
        quickAddTrace,
        repeatTrace,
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
        const machine = yield* LocalMachine.start(
          AddMealFoodMachine,
          data
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              views,
              _replaced().layer,
              Layer.mock(MealEntries.MealEntries, {})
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
          AddMealFoodStates.matches(state, "Logging.Quantity.Entering")
        );
        yield* machine.send(
          AddMealFoodEvents.ChangeQuantity({ quantityAmount: "15" })
        );
        yield* Queue.offer(changes, undefined);
        const refreshed = yield* Machine.waitFor(machine, ({ state }) =>
          state.value.foods.some((food) => food.id === banana.id)
        );

        expect(
          AddMealFoodStates.matches(
            refreshed.state,
            "Logging.Quantity.Entering"
          )
        ).toBe(true);
        expect(refreshed.state.value.quantityAmount).toBe("15");
        expect(refreshed.state.value.repeat).toBeNull();

        const search = yield* foodSearch.state;
        expect(search.value.matchingFoods.map(({ id }) => id)).toContain(
          banana.id
        );
      }).pipe(Effect.scoped)
  );

  it.live(
    "selects a food through the search child, submits it and returns to the day",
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
        const machine = yield* LocalMachine.start(
          AddMealFoodMachine,
          data
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              _quietViews,
              navigation.layer,
              Layer.mock(MealEntries.MealEntries, {
                create: ({ input }) =>
                  Effect.sync(() => {
                    created.push(input);

                    return new MealEntries.CreatedMealEntry({
                      mealEntry: entry,
                    });
                  }),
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
          AddMealFoodStates.matches(state, "Logging.Quantity.Entering")
        );
        yield* machine.send(
          AddMealFoodEvents.ChangeQuantity({ quantityAmount: "150" })
        );
        yield* machine.send(AddMealFoodEvents.Submit());
        yield* Machine.waitFor(
          machine,
          ({ state }) =>
            navigation.replaced.length === 1 &&
            AddMealFoodStates.matches(state, "Logging.Quantity.Submitted")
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
        expect(navigation.replaced).toEqual([
          { pathname: "/days/[dateKey]", params: { dateKey: pastDateKey } },
        ]);
      }).pipe(Effect.scoped)
  );

  it.live("returns home after logging food for today", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const today = Domain.DateKey.make(todayDateKey());
      const navigation = _replaced();
      const entry = yield* makeCatalogMealEntry({
        dateKey: today,
        foodId: eggs.id,
        id: "44444444-4444-4444-8444-444444444444",
        mealId: breakfastMealId,
      });
      const machine = yield* LocalMachine.start(AddMealFoodMachine, {
        ...data,
        dateKey: today,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            _quietViews,
            navigation.layer,
            Layer.mock(MealEntries.MealEntries, {
              create: () =>
                Effect.succeed(
                  new MealEntries.CreatedMealEntry({ mealEntry: entry })
                ),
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
      yield* machine.send(AddMealFoodEvents.Submit());
      yield* Machine.waitFor(
        machine,
        ({ state }) =>
          navigation.replaced.length === 1 &&
          AddMealFoodStates.matches(state, "Logging.Quantity.Submitted")
      );

      expect(navigation.replaced).toEqual(["/"]);
    }).pipe(Effect.scoped)
  );

  it.live("shows a notice when the meal entry cannot be created", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const machine = yield* LocalMachine.start(AddMealFoodMachine, data).pipe(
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
      yield* machine.send(AddMealFoodEvents.Submit());

      const failed = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.notice !== null
      );

      expect(failed.state.value.notice).toBe(
        "Could not find that food. Pick another food and try again."
      );
      expect(
        AddMealFoodStates.matches(failed.state, "Logging.Quantity.Entering")
      ).toBe(true);
    }).pipe(Effect.scoped)
  );

  it.live("clears the child selection when returning to food search", () =>
    Effect.gen(function* () {
      const { data, eggs } = yield* _fixtures;
      const machine = yield* LocalMachine.start(AddMealFoodMachine, data).pipe(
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
        AddMealFoodStates.matches(state, "Logging.Quantity.Entering")
      );
      yield* machine.send(AddMealFoodEvents.ClearSelectedFood());
      yield* Machine.waitFor(machine, ({ state }) =>
        AddMealFoodStates.matches(state, "Logging.SelectingFood")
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
        const machine = yield* LocalMachine.start(
          AddMealFoodMachine,
          data
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              _quietViews,
              navigation.layer,
              Layer.mock(MealEntries.MealEntries, {
                create: ({ input }) =>
                  Effect.sync(() => {
                    created.push(input);

                    return new MealEntries.CreatedMealEntry({
                      mealEntry: entry,
                    });
                  }),
              })
            )
          )
        );

        yield* machine.send(AddMealFoodEvents.QuickAdd({ food: eggs }));
        const added = yield* Machine.waitFor(
          machine,
          ({ state }) =>
            state.value.confirmation !== null &&
            AddMealFoodStates.matches(state, "Logging.SelectingFood")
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
        expect(navigation.replaced).toEqual([]);
      }).pipe(Effect.scoped)
  );

  it.live("does not quick add a food never logged in this meal", () =>
    Effect.gen(function* () {
      const { apple, data } = yield* _fixtures;

      expect(
        yield* Machine.can(
          AddMealFoodMachine,
          (yield* MachineTest.run(AddMealFoodMachine, {
            input: data,
            events: [],
          })).final,
          AddMealFoodEvents.QuickAdd({ food: apple })
        )
      ).toBe(false);
      expect(
        yield* Machine.can(
          AddMealFoodMachine,
          (yield* MachineTest.run(AddMealFoodMachine, {
            input: { ...data, repeat: null },
            events: [],
          })).final,
          AddMealFoodEvents.RepeatMeal({ source: "previous" })
        )
      ).toBe(false);
    })
  );

  it.live(
    "adds all entries of the previous meal at once and returns to the day",
    () =>
      Effect.gen(function* () {
        const { data, previousEntry } = yield* _fixtures;
        const navigation = _replaced();
        const copied: MealEntries.CopyMealEntriesInput[] = [];
        const machine = yield* LocalMachine.start(
          AddMealFoodMachine,
          data
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              _quietViews,
              navigation.layer,
              Layer.mock(MealEntries.MealEntries, {
                copyToMeal: ({ input }) =>
                  Effect.sync(() => {
                    copied.push(input);

                    return new MealEntries.CopiedMealEntries({
                      mealEntries: [],
                    });
                  }),
              })
            )
          )
        );

        yield* machine.send(
          AddMealFoodEvents.RepeatMeal({ source: "previous" })
        );
        yield* Machine.waitFor(
          machine,
          ({ state }) =>
            navigation.replaced.length === 1 &&
            AddMealFoodStates.matches(state, "Logging.Repeated")
        );

        expect(copied).toEqual([
          {
            dateKey: pastDateKey,
            mealEntryIds: [previousEntry.id],
            mealId: breakfastMealId,
          },
        ]);
        expect(navigation.replaced).toEqual([
          { pathname: "/days/[dateKey]", params: { dateKey: pastDateKey } },
        ]);
      }).pipe(Effect.scoped)
  );

  it.live("keeps the screen open with a notice when repeating fails", () =>
    Effect.gen(function* () {
      const { data } = yield* _fixtures;
      const machine = yield* LocalMachine.start(AddMealFoodMachine, data).pipe(
        Effect.provide(
          Layer.mergeAll(
            _quietViews,
            _replaced().layer,
            Layer.mock(MealEntries.MealEntries, {
              copyToMeal: () =>
                Effect.fail(
                  new Store.NutritionStoreError({ cause: "database locked" })
                ),
            })
          )
        )
      );

      yield* machine.send(AddMealFoodEvents.RepeatMeal({ source: "previous" }));
      const failed = yield* Machine.waitFor(
        machine,
        ({ state }) => state.value.notice !== null
      );

      expect(failed.state.value.notice).toBe(
        "Could not repeat this meal. Please try again."
      );
      expect(
        AddMealFoodStates.matches(failed.state, "Logging.SelectingFood")
      ).toBe(true);
    }).pipe(Effect.scoped)
  );
});
