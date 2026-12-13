import { ActivityId, UndoRefused } from "@mai/api/activity";
import { CurrentCaller } from "@mai/api/caller";
import { ToolRefused } from "@mai/api/mcp/errors";
import type { ToolRefusalReason } from "@mai/api/mcp/errors";
import {
  AddedWater,
  ChangedEntry,
  CreatedFood,
  LoggedMeal,
  ReadTools,
  RecordedEvent,
  SavedWeight,
  UndoneWrite,
  WriteTools,
} from "@mai/api/mcp/tools";
import type {
  CatalogEntryInput,
  EntryInput,
  OneOffEntryInput,
} from "@mai/api/mcp/tools";
import { ActivityLog } from "@mai/api/services/activity-log";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import {
  dateKeyIsoWeekday,
  shiftDateKey,
} from "@mai/nutrition/date-key-arithmetic";
import { FoodId, MealEntryId, mealEntryFoodIds } from "@mai/nutrition/domain";
import type { DateKey, Food, MealEntry, Plan } from "@mai/nutrition/domain";
import {
  summarizeNutritionPeriod,
  trailingPeriodRange,
  weekPeriodRange,
  weightReportRangeForPeriod,
} from "@mai/nutrition/period-summary";
import { NutrientNames } from "@mai/nutrition/reporting";
import type { NutrientName } from "@mai/nutrition/reporting";
import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import {
  ChangedWaterServings,
  DailyLogs,
} from "@mai/nutrition/services/daily-logs";
import { Foods } from "@mai/nutrition/services/foods";
import {
  CopiedMealEntries,
  CreatedMealEntry,
  MealEntries,
} from "@mai/nutrition/services/meal-entries";
import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { NutritionStore } from "@mai/nutrition/services/store";
import {
  Array,
  Effect,
  Layer,
  Match,
  MutableHashMap,
  Option,
  Order,
  Predicate,
  Schema,
} from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { pushText } from "../activity/push-text.ts";
import { Activities } from "../services/activity.ts";
import { Secrets } from "../services/secrets.ts";
import { Writes } from "../services/writes.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import {
  describeMaintenance,
  nutrientValue,
  oneOffNutrients,
} from "./explain.ts";
import {
  normalizeText,
  sameFood,
  searchScore,
  textWords,
} from "./text-matching.ts";
import { runToolWrite } from "./tool-writes.ts";
import {
  entryView,
  foodMatch,
  mealViews,
  nutrientsOf,
  ownedEntryIds,
  targetsOf,
  totalsOf,
} from "./views.ts";

const MaxGrams = 5000;
const MaxMilliliters = 5000;
const MaxPortionCount = 50;
const MaxEntriesPerCall = 20;
const MaxOneOffEnergyKcal = 10000;
const MaxOneOffGrams = 1000;
const MinWeightKilograms = 20;
const MaxWeightKilograms = 400;
const MaxWaterServings = 20;
const MaxPeriodDays = 366;

const Weekdays: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const RefusalByTag: Record<
  string,
  { readonly reason: ToolRefusalReason; readonly message: string }
> = {
  FoodNotFound: {
    reason: "unknown-food",
    message:
      "That food is not in the catalog. Search with search_foods and use a foodId from the results.",
  },
  FoodPortionNotFound: {
    reason: "unknown-portion",
    message: "That food has no such portion. search_foods lists its portions.",
  },
  MealNotFound: {
    reason: "unknown-meal",
    message: "The day's meal plan has no such meal.",
  },
  MealEntryNotFound: {
    reason: "unknown-entry",
    message: "No entry has this id. get_day lists entries with their ids.",
  },
  IncompatibleFoodMeasurement: {
    reason: "invalid-input",
    message:
      "This food cannot be measured in that unit. Use grams for a food listed per 100 g, milliliters for one listed per 100 ml, or one of its named portions.",
  },
  NoMealPlans: {
    reason: "no-meal-plan",
    message:
      "The owner has no meal plan yet, so nothing can be logged. Ask them to create one in the Mai app.",
  },
  RecordableEventArchived: {
    reason: "unknown-event",
    message: "That event is archived. get_day lists the events in use.",
  },
  RecordedEventDateNotInPast: {
    reason: "invalid-date",
    message: "That day is not in the past.",
  },
  ActivityNotFound: {
    reason: "unknown-activity",
    message: "No write has this activity id. recent_activity lists them.",
  },
};

const _refusals = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catch((error) => {
      if (error instanceof ToolRefused) {
        return Effect.fail(error);
      }
      if (error instanceof UndoRefused) {
        return Effect.fail(
          refuse({ reason: "undo-refused", message: error.message })
        );
      }
      const refusal =
        RefusalByTag[
          Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
            ? error._tag
            : ""
        ];
      return refusal === undefined
        ? Effect.die(error)
        : Effect.fail(refuse(refusal));
    })
  );

const _inRange = (options: {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly what: string;
  readonly unit: string;
}) =>
  Number.isFinite(options.value) &&
  options.value > options.min &&
  options.value <= options.max
    ? Effect.succeed(options.value)
    : Effect.fail(
        refuse({
          reason: "amount-out-of-range",
          message: `${options.what} must be more than ${options.min} and at most ${options.max} ${options.unit}; got ${options.value}. If the owner really means this, ask them to log it in the app.`,
        })
      );

const _oneOffValues = (
  input: Partial<Record<NutrientName, number>>
): Effect.Effect<Partial<Record<NutrientName, number>>, ToolRefused> => {
  const maxOf = (name: NutrientName) =>
    name === "energyKcal" ? MaxOneOffEnergyKcal : MaxOneOffGrams;
  const invalid = NutrientNames.filter((name) => {
    const value = input[name];
    return (
      value !== undefined &&
      !(Number.isFinite(value) && value >= 0 && value <= maxOf(name))
    );
  });
  return Array.isReadonlyArrayNonEmpty(invalid)
    ? Effect.fail(
        refuse({
          reason: "amount-out-of-range",
          message: `Out of range: ${invalid
            .map((name) => `${name} ${input[name]} (0 to ${maxOf(name)})`)
            .join(", ")}. Values are for the whole amount eaten.`,
        })
      )
    : Effect.succeed(input);
};

const _kcal = (value: number | null) =>
  value === null ? "unknown energy" : `${value} kcal`;

const UndoTargetRow = Schema.Struct({ id: Schema.Int });

const _toolContext = Effect.context<
  | Foods
  | MealEntries
  | DailyLogs
  | BodyWeights
  | BodyWeightReports
  | NutritionReports
  | NutritionStore
  | RecordableEvents
  | RecordedEvents
  | ActivityLog
  | Activities
  | OwnerDay
  | Writes
  | Secrets
  | SqlClient.SqlClient
>();

const _services = Effect.gen(function* () {
  const context = yield* _toolContext;
  const foods = yield* Foods;
  const mealEntries = yield* MealEntries;
  const dailyLogs = yield* DailyLogs;
  const store = yield* NutritionStore;
  const ownerDay = yield* OwnerDay;
  const recordableEvents = yield* RecordableEvents;

  const provide = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provide(effect, context);

  const openPlan = (dateKey: DateKey) =>
    _refusals(dailyLogs.open({ input: { dateKey } })).pipe(
      Effect.map((day) => ({ day, plan: day.selectedPlan }))
    );

  const foodsFor = (entries: readonly MealEntry[]) => {
    const ids = mealEntryFoodIds(entries);
    return Array.isReadonlyArrayNonEmpty(ids)
      ? foods.getMany({ input: { foodIds: ids } }).pipe(
          Effect.catchTag("FoodNotFound", () =>
            foods
              .list()
              .pipe(
                Effect.map((all) => all.filter((food) => ids.includes(food.id)))
              )
          ),
          Effect.orDie
        )
      : Effect.succeed([]);
  };

  const dayEntries = (dateKey: DateKey) =>
    Effect.gen(function* () {
      const entries = yield* mealEntries
        .listForDay({ input: { dateKey } })
        .pipe(Effect.orDie);
      return { entries, foods: yield* foodsFor(entries) };
    });

  const ownedIds = (entries: readonly MealEntry[]) =>
    Effect.gen(function* () {
      const caller = yield* CurrentCaller;
      return caller.kind === "session"
        ? []
        : yield* ownedEntryIds({
            callerId: caller.id,
            entryIds: entries.map((entry) => entry.id),
          });
    });

  const search = (options: {
    readonly query: string;
    readonly limit: number;
  }) =>
    Effect.gen(function* () {
      const all = yield* foods.list().pipe(Effect.orDie);
      const usage = yield* mealEntries.listFoodUsage().pipe(Effect.orDie);
      const lastUsed = MutableHashMap.empty<string, number>();
      usage.forEach((item) => {
        MutableHashMap.set(
          lastUsed,
          item.foodId,
          item.latestUsedAt.epochMilliseconds
        );
      });
      const usedAt = (food: Food) =>
        Option.getOrElse(MutableHashMap.get(lastUsed, food.id), () => 0);
      const scored = all
        .map((food) => ({
          food,
          score: searchScore({ food, query: options.query }),
        }))
        .filter((item) => item.score > 0);
      const ranked = Array.sort(
        scored,
        Order.combine(
          Order.mapInput(
            Order.flip(Order.Number),
            (item: (typeof scored)[number]) => item.score
          ),
          Order.mapInput(
            Order.flip(Order.Number),
            (item: (typeof scored)[number]) => usedAt(item.food)
          )
        )
      ).slice(0, options.limit);
      return yield* Effect.forEach(ranked, ({ food }) =>
        Effect.gen(function* () {
          const used = usedAt(food);
          return foodMatch({
            food,
            lastLogged:
              used === 0
                ? null
                : (yield* ownerDay.localDateTime(used)).slice(0, 10),
          });
        })
      );
    });

  const unknownFood = (foodId: string) =>
    Effect.gen(function* () {
      const matches = Option.isSome(Schema.decodeOption(FoodId)(foodId))
        ? []
        : yield* search({ query: foodId, limit: 5 });
      return yield* refuse({
        reason: "unknown-food",
        message: Array.isReadonlyArrayNonEmpty(matches)
          ? `No food has the id "${foodId}". Closest matches: ${matches
              .map(
                (match) =>
                  `${match.name}${match.brand === null ? "" : ` (${match.brand})`} foodId ${match.foodId}`
              )
              .join("; ")}. Confirm with the owner which one they mean.`
          : `No food has the id "${foodId}". Search with search_foods, or log a one-off entry, or create the food from a label with create_food.`,
      });
    });

  const findFood = (foodId: string) =>
    Effect.gen(function* () {
      const id = Schema.decodeOption(FoodId)(foodId);
      const found = Option.isSome(id)
        ? yield* store.findFoodById(id.value).pipe(Effect.orDie)
        : [];
      return yield* Option.match(Array.head(found), {
        onNone: () => unknownFood(foodId),
        onSome: Effect.succeed,
      });
    });

  const catalogQuantity = (options: {
    readonly food: Food;
    readonly input: Pick<
      CatalogEntryInput,
      "grams" | "milliliters" | "portion" | "count"
    >;
  }) =>
    Effect.gen(function* () {
      const { input, food } = options;
      const given = [
        input.grams !== undefined,
        input.milliliters !== undefined,
        input.portion !== undefined,
      ].filter(Boolean).length;
      if (given !== 1) {
        return yield* refuse({
          reason: "invalid-input",
          message: `Give exactly one of grams, milliliters or portion for ${food.name}.`,
        });
      }
      if (input.grams !== undefined) {
        const grams = yield* _inRange({
          value: input.grams,
          min: 0,
          max: MaxGrams,
          what: `The amount of ${food.name}`,
          unit: "g",
        });
        return {
          _tag: "MeasuredFoodQuantity" as const,
          amount: String(grams),
          unit: "g" as const,
        };
      }
      if (input.milliliters !== undefined) {
        const milliliters = yield* _inRange({
          value: input.milliliters,
          min: 0,
          max: MaxMilliliters,
          what: `The amount of ${food.name}`,
          unit: "ml",
        });
        return {
          _tag: "MeasuredFoodQuantity" as const,
          amount: String(milliliters),
          unit: "ml" as const,
        };
      }
      const wanted = normalizeText(input.portion ?? "");
      const portion = Array.findFirst(
        food.portions,
        (candidate) =>
          candidate.id === input.portion ||
          normalizeText(candidate.name) === wanted
      );
      if (Option.isNone(portion)) {
        return yield* refuse({
          reason: "unknown-portion",
          message: Array.isReadonlyArrayNonEmpty(food.portions)
            ? `${food.name} has no portion "${input.portion ?? ""}". Its portions are: ${food.portions.map((item) => `${item.name} (${item.size.amount} ${item.size.unit})`).join(", ")}. Or give grams.`
            : `${food.name} has no named portions. Give grams instead.`,
        });
      }
      const count = yield* _inRange({
        value: input.count ?? 1,
        min: 0,
        max: MaxPortionCount,
        what: `The number of ${portion.value.name} portions`,
        unit: "portions",
      });
      return {
        _tag: "PortionFoodQuantity" as const,
        count: String(count),
        portionId: portion.value.id,
      };
    });

  const prepareEntry = (entry: EntryInput) =>
    Effect.gen(function* () {
      if (entry.kind === "catalog") {
        const food = yield* findFood(entry.foodId);
        const quantity = yield* catalogQuantity({ food, input: entry });
        return { _tag: "Catalog" as const, entry, food, quantity };
      }
      return yield* prepareOneOff(entry);
    });

  const prepareOneOff = (entry: OneOffEntryInput) =>
    Effect.gen(function* () {
      const name = entry.name.trim();
      if (name === "" || name.length > 120) {
        return yield* refuse({
          reason: "invalid-input",
          message: "A one-off entry needs a name of at most 120 characters.",
        });
      }
      const values = yield* _oneOffValues(entry);
      return {
        _tag: "OneOff" as const,
        name,
        amountDescription: entry.amountDescription.trim().slice(0, 120),
        note: (entry.note ?? "").trim().slice(0, 500),
        nutrients: oneOffNutrients({
          values,
          estimated: entry.nutrientAccuracy === "estimated",
        }),
      };
    });

  type PreparedEntry = Effect.Success<ReturnType<typeof prepareEntry>>;

  const createEntry = (options: {
    readonly prepared: PreparedEntry;
    readonly dateKey: DateKey;
    readonly mealId: string;
  }) =>
    _refusals(
      Effect.gen(function* (): Effect.fn.Return<MealEntry, unknown> {
        const prepared = options.prepared;
        if (prepared._tag === "Catalog") {
          const created = yield* mealEntries.create({
            input: {
              dateKey: options.dateKey,
              mealId: options.mealId,
              foodId: prepared.food.id,
              quantity: prepared.quantity,
              quantityAccuracy: prepared.entry.amountAccuracy,
            },
          });
          return created.mealEntry;
        }
        const created = yield* mealEntries.createOneOff({
          input: {
            dateKey: options.dateKey,
            mealId: options.mealId,
            name: prepared.name,
            amountDescription: prepared.amountDescription,
            note: prepared.note,
            nutrients: prepared.nutrients,
          },
        });
        return created.mealEntry;
      })
    );

  const loggedMeal = (options: {
    readonly dateKey: DateKey;
    readonly plan: Plan;
    readonly mealId: string;
    readonly mealName: string;
    readonly resolvedFrom: "named" | "time-of-day";
    readonly recorded: readonly MealEntry[];
    readonly activityId: number;
    readonly verb: string;
  }) =>
    Effect.gen(function* () {
      const day = yield* dayEntries(options.dateKey);
      const mealEntriesOfMeal = day.entries.filter(
        (entry) => entry.mealId === options.mealId
      );
      const dayBreakdown = totalsOf(day);
      const recordedFoods = yield* foodsFor(options.recorded);
      const recorded = options.recorded.map((entry) =>
        entryView({ entry, foods: recordedFoods, own: true })
      );
      const recordedTotals = nutrientsOf(
        totalsOf({ entries: options.recorded, foods: recordedFoods })
      );
      const estimatedCount = recorded.filter(
        (entry) => entry.nutrientsEstimated
      ).length;
      return {
        date: options.dateKey,
        meal: options.mealName,
        mealResolvedFrom: options.resolvedFrom,
        recorded,
        mealTotals: nutrientsOf(
          totalsOf({ entries: mealEntriesOfMeal, foods: day.foods })
        ),
        dayTotals: nutrientsOf(dayBreakdown),
        targets: targetsOf({ plan: options.plan, breakdown: dayBreakdown }),
        activityId: options.activityId,
        replayed: false,
        summary: `${options.verb} ${recorded.length} ${recorded.length === 1 ? "item" : "items"} (${_kcal(recordedTotals.energyKcal)}) in ${options.mealName} on ${options.dateKey}${options.resolvedFrom === "time-of-day" ? `, chosen from the time of day` : ""}${estimatedCount > 0 ? `; ${estimatedCount} marked estimated` : ""}. Undo with activity ${options.activityId}.`,
      };
    });

  const changedEntry = (options: {
    readonly entry: MealEntry;
    readonly previous: MealEntry | null;
    readonly activityId: number;
    readonly verb: string;
  }) =>
    Effect.gen(function* () {
      const dateKey = options.entry.dateKey;
      const { plan } = yield* openPlan(dateKey);
      const day = yield* dayEntries(dateKey);
      const involved = [
        options.entry,
        ...(options.previous === null ? [] : [options.previous]),
      ];
      const involvedFoods = yield* foodsFor(involved);
      const breakdown = totalsOf(day);
      const mealName =
        plan.meals.find((meal) => meal.id === options.entry.mealId)?.name ??
        options.entry.mealId;
      const view = entryView({
        entry: options.entry,
        foods: involvedFoods,
        own: true,
      });
      return {
        date: dateKey,
        meal: mealName,
        entry: view,
        previous:
          options.previous === null
            ? null
            : entryView({
                entry: options.previous,
                foods: involvedFoods,
                own: true,
              }),
        dayTotals: nutrientsOf(breakdown),
        targets: targetsOf({ plan, breakdown }),
        activityId: options.activityId,
        replayed: false,
        summary: `${options.verb} ${view.name} (${view.amount}) in ${mealName} on ${dateKey}. The day is now at ${_kcal(nutrientsOf(breakdown).energyKcal)}. Undo with activity ${options.activityId}.`,
      };
    });

  const ownEntry = (entryId: string) =>
    Effect.gen(function* () {
      const id = Schema.decodeOption(MealEntryId)(entryId);
      const found = Option.isSome(id)
        ? yield* store.findMealEntryById(id.value).pipe(Effect.orDie)
        : [];
      const entry = yield* Option.match(Array.head(found), {
        onNone: () =>
          Effect.fail(
            refuse(
              RefusalByTag["MealEntryNotFound"] ?? {
                reason: "unknown-entry",
                message: "No entry has this id.",
              }
            )
          ),
        onSome: Effect.succeed,
      });
      const owned = yield* ownedIds([entry]);
      if (!owned.includes(entry.id)) {
        return yield* refuse({
          reason: "not-allowed",
          message: `This entry (${entry.dateKey}) was not recorded by this connection, so it cannot be changed here. Ask the owner to change it in the Mai app.`,
        });
      }
      return entry;
    });

  const recordableByName = (name: string) =>
    Effect.gen(function* () {
      const all = yield* recordableEvents.list().pipe(Effect.orDie);
      const active = all.filter((event) => event.archivedAt === undefined);
      const wanted = normalizeText(name);
      return yield* Option.match(
        Array.findFirst(
          active,
          (event) => event.id === name || normalizeText(event.name) === wanted
        ),
        {
          onNone: () =>
            Effect.fail(
              refuse({
                reason: "unknown-event",
                message: Array.isReadonlyArrayNonEmpty(active)
                  ? `The owner does not track "${name}". Tracked events: ${active.map((event) => event.name).join(", ")}.`
                  : "The owner tracks no events yet.",
              })
            ),
          onSome: Effect.succeed,
        }
      );
    });

  return {
    provide,
    openPlan,
    foodsFor,
    dayEntries,
    ownedIds,
    search,
    prepareEntry,
    createEntry,
    loggedMeal,
    changedEntry,
    ownEntry,
    catalogQuantity,
    recordableByName,
    findFood,
  };
});

export const ReadToolsLayer = ReadTools.toLayer(
  Effect.gen(function* () {
    const services = yield* _services;
    const ownerDay = yield* OwnerDay;
    const bodyWeights = yield* BodyWeights;
    const recordedEvents = yield* RecordedEvents;
    const recordableEvents = yield* RecordableEvents;
    const nutritionReports = yield* NutritionReports;
    const bodyWeightReports = yield* BodyWeightReports;
    const mealEntries = yield* MealEntries;
    const activities = yield* Activities;
    const sql = yield* SqlClient.SqlClient;
    const { provide } = services;

    const resolveRange = (options: {
      readonly period: string;
      readonly startDate: string | undefined;
      readonly endDate: string | undefined;
      readonly today: DateKey;
    }) =>
      Effect.gen(function* () {
        const { today } = options;
        const monthStart = (dateKey: DateKey) =>
          ownerDay.resolveDate({
            date: `${dateKey.slice(0, 8)}01`,
            allowFuture: true,
          });
        const monthOf = (dateKey: DateKey) =>
          Effect.gen(function* () {
            const start = yield* monthStart(dateKey);
            const nextMonth = yield* shiftDateKey({ dateKey: start, days: 32 });
            const nextStart = yield* monthStart(nextMonth);
            return {
              startDateKey: start,
              endDateKey: yield* shiftDateKey({ dateKey: nextStart, days: -1 }),
            };
          });
        const customRange = Effect.gen(function* () {
          const startDateKey = yield* ownerDay.resolveDate({
            date: options.startDate ?? "",
            allowFuture: true,
          });
          const endDateKey = yield* ownerDay.resolveDate({
            date: options.endDate ?? "today",
            allowFuture: true,
          });
          if (startDateKey > endDateKey) {
            return yield* refuse({
              reason: "invalid-date",
              message: `startDate ${startDateKey} is after endDate ${endDateKey}.`,
            });
          }
          const limit = yield* shiftDateKey({
            dateKey: startDateKey,
            days: MaxPeriodDays - 1,
          });
          if (endDateKey > limit) {
            return yield* refuse({
              reason: "invalid-date",
              message: `A range covers at most ${MaxPeriodDays} days.`,
            });
          }
          return { startDateKey, endDateKey };
        });
        return yield* Match.value(options.period).pipe(
          Match.when("this-week", () => weekPeriodRange({ dateKey: today })),
          Match.when("last-week", () =>
            shiftDateKey({ dateKey: today, days: -7 }).pipe(
              Effect.flatMap((dateKey) => weekPeriodRange({ dateKey }))
            )
          ),
          Match.when("last-7-days", () =>
            trailingPeriodRange({ dayCount: 7, endDateKey: today })
          ),
          Match.when("last-30-days", () =>
            trailingPeriodRange({ dayCount: 30, endDateKey: today })
          ),
          Match.when("this-month", () => monthOf(today)),
          Match.when("last-month", () =>
            monthStart(today).pipe(
              Effect.flatMap((start) =>
                shiftDateKey({ dateKey: start, days: -1 })
              ),
              Effect.flatMap(monthOf)
            )
          ),
          Match.orElse(() => customRange)
        );
      });

    return {
      search_foods: ({ query, limit }) =>
        provide(
          Effect.gen(function* () {
            const size = Math.min(Math.max(Math.round(limit ?? 8), 1), 20);
            if (!Array.isReadonlyArrayNonEmpty(textWords(query))) {
              return yield* refuse({
                reason: "invalid-input",
                message: "Give some words of the food's name or brand.",
              });
            }
            return { foods: yield* services.search({ query, limit: size }) };
          })
        ),
      get_day: ({ date }) =>
        provide(
          _refusals(
            Effect.gen(function* () {
              const owner = yield* ownerDay.now;
              const dateKey = yield* ownerDay.resolveDate({
                date,
                allowFuture: true,
              });
              const { day, plan } = yield* services.openPlan(dateKey);
              const { entries, foods } = yield* services.dayEntries(dateKey);
              const owned = yield* services.ownedIds(entries);
              const breakdown = totalsOf({ entries, foods });
              const weight = yield* bodyWeights.findByDate({
                input: { dateKey },
              });
              const recorded = yield* recordedEvents.listRange({
                input: { startDateKey: dateKey, endDateKey: dateKey },
              });
              const eventTypes = yield* recordableEvents.list();
              const weekday = yield* dateKeyIsoWeekday({ dateKey });
              return {
                date: dateKey,
                weekday: Weekdays[weekday - 1] ?? "",
                isToday: dateKey === owner.todayDateKey,
                mode:
                  day._tag === "OpenedDay"
                    ? day.dailyLog.mode
                    : ("not-recorded" as const),
                planName: plan.name,
                meals: mealViews({ plan, entries, foods, owned }),
                totals: nutrientsOf(breakdown),
                estimatedEnergyKcal: Math.round(breakdown.estimated.energyKcal),
                targets: targetsOf({ plan, breakdown }),
                weightKilograms:
                  weight === null ? null : weight.weightKilograms,
                waterServings:
                  day._tag === "OpenedDay" ? day.dailyLog.waterServings : null,
                events: recorded.flatMap((event) =>
                  Option.toArray(
                    Option.map(
                      Array.findFirst(
                        eventTypes,
                        (type) => type.id === event.recordableEventId
                      ),
                      (type) => type.name
                    )
                  )
                ),
                eventTypes: eventTypes
                  .filter((type) => type.archivedAt === undefined)
                  .map((type) => type.name),
              };
            })
          )
        ),
      get_period_summary: ({ period, startDate, endDate }) =>
        provide(
          _refusals(
            Effect.gen(function* () {
              const owner = yield* ownerDay.now;
              const range = yield* resolveRange({
                period,
                startDate,
                endDate,
                today: owner.todayDateKey,
              });
              const nutrition = yield* nutritionReports.getRange({
                input: range,
              });
              const weight = yield* bodyWeightReports.getRange({
                input: yield* weightReportRangeForPeriod(range),
              });
              const summary = yield* summarizeNutritionPeriod({
                nutrition,
                todayDateKey: owner.todayDateKey,
                weight,
              });
              return {
                startDate: summary.startDateKey,
                endDate: summary.endDateKey,
                today: summary.todayDateKey,
                accounting: summary.dayAccounting,
                nutrients: summary.nutrients,
                weight: summary.weight,
                maintenance: summary.maintenance,
                maintenanceExplanation: describeMaintenance(
                  summary.maintenance
                ),
                needsAttention: summary.needsAttention,
                days: summary.days.map((day) => ({
                  date: day.dateKey,
                  state: day.state,
                  energyKcal:
                    day.nutrients.energyKcal.value === null
                      ? null
                      : Math.round(day.nutrients.energyKcal.value),
                })),
              };
            }).pipe(
              Effect.catchTag("NoNutritionReportPlans", () =>
                Effect.fail(
                  refuse(
                    RefusalByTag["NoMealPlans"] ?? {
                      reason: "no-meal-plan",
                      message: "The owner has no meal plan yet.",
                    }
                  )
                )
              )
            )
          )
        ),
      list_repeatable_meals: ({ date }) =>
        provide(
          _refusals(
            Effect.gen(function* () {
              const dateKey = yield* ownerDay.resolveDate({
                date,
                allowFuture: true,
              });
              const { plan } = yield* services.openPlan(dateKey);
              const suggestions = yield* mealEntries.listRepeatSuggestions({
                input: { dateKey, planId: plan.id },
              });
              const describe = (entries: readonly MealEntry[]) =>
                Effect.gen(function* () {
                  const foods = yield* services.foodsFor(entries);
                  return {
                    items: entries.map((entry) => {
                      const view = entryView({ entry, foods, own: false });
                      return `${view.name}, ${view.amount}`;
                    }),
                    energyKcal: nutrientsOf(totalsOf({ entries, foods }))
                      .energyKcal,
                  };
                });
              const meals = yield* Effect.forEach(suggestions, (suggestion) =>
                Effect.gen(function* () {
                  const meal =
                    plan.meals.find((item) => item.id === suggestion.mealId)
                      ?.name ?? suggestion.mealId;
                  const previous =
                    suggestion.previous === null
                      ? null
                      : {
                          date: suggestion.previous.dateKey,
                          meal: suggestion.previous.mealName,
                          ...(yield* describe(suggestion.previous.entries)),
                        };
                  const usual =
                    suggestion.usual === null
                      ? null
                      : {
                          items: (yield* describe(suggestion.usual.entries))
                            .items,
                          matchingDays: suggestion.usual.matchingDays,
                          windowDays: suggestion.usual.windowDays,
                        };
                  return { meal, previous, usual };
                })
              );
              return { date: dateKey, meals };
            })
          )
        ),
      recent_activity: ({ limit }) =>
        provide(
          Effect.gen(function* () {
            const caller = yield* CurrentCaller;
            const size = Math.min(Math.max(Math.round(limit ?? 10), 1), 50);
            const rows = yield* SqlSchema.findAll({
              Request: Schema.Struct({}),
              Result: UndoTargetRow,
              execute: () => sql`
                SELECT id FROM mai_server_activity
                WHERE caller_id = ${caller.id}
                ORDER BY id DESC LIMIT ${size}
              `,
            })({}).pipe(Effect.orDie);
            const entries = yield* Effect.forEach(rows, (row) =>
              activities.find(row.id).pipe(Effect.orDie)
            );
            const items = yield* Effect.forEach(
              entries.flatMap((entry) => Option.toArray(entry)),
              (entry) =>
                Effect.gen(function* () {
                  const text = pushText(entry);
                  return {
                    activityId: entry.id,
                    at: yield* ownerDay.localDateTime(entry.at),
                    title: text.title,
                    detail: text.body,
                    undo:
                      entry.undo._tag === "UndoAvailable"
                        ? ("available" as const)
                        : entry.undo._tag === "Undone"
                          ? ("undone" as const)
                          : ("unavailable" as const),
                  };
                })
            );
            return { entries: items };
          })
        ),
    };
  })
);

export const WriteToolsLayer = WriteTools.toLayer(
  Effect.gen(function* () {
    const services = yield* _services;
    const ownerDay = yield* OwnerDay;
    const mealEntries = yield* MealEntries;
    const dailyLogs = yield* DailyLogs;
    const bodyWeights = yield* BodyWeights;
    const recordedEvents = yield* RecordedEvents;
    const foods = yield* Foods;
    const activityLog = yield* ActivityLog;
    const sql = yield* SqlClient.SqlClient;
    const { provide } = services;

    return {
      log_meal: (params) =>
        provide(
          Effect.gen(function* () {
            if (
              !Array.isReadonlyArrayNonEmpty(params.entries) ||
              params.entries.length > MaxEntriesPerCall
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message: `Give between 1 and ${MaxEntriesPerCall} entries.`,
              });
            }
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            const { plan } = yield* services.openPlan(dateKey);
            const resolved = yield* ownerDay.resolveMeal({
              plan,
              dateKey,
              meal: params.meal,
              time: params.time,
            });
            const prepared = yield* Effect.forEach(
              params.entries,
              services.prepareEntry
            );
            return yield* runToolWrite({
              tool: "log_meal",
              idempotencyKey: params.idempotencyKey,
              params,
              success: LoggedMeal,
              write: Effect.forEach(prepared, (entry) =>
                services.createEntry({
                  prepared: entry,
                  dateKey,
                  mealId: resolved.meal.id,
                })
              ).pipe(
                Effect.map((created) =>
                  created.length === 1 && created[0] !== undefined
                    ? new CreatedMealEntry({ mealEntry: created[0] })
                    : new CopiedMealEntries({ mealEntries: created })
                )
              ),
              respond: ({ result, activityId }) =>
                services.loggedMeal({
                  dateKey,
                  plan,
                  mealId: resolved.meal.id,
                  mealName: resolved.meal.name,
                  resolvedFrom: resolved.resolvedFrom,
                  recorded:
                    result instanceof CreatedMealEntry
                      ? [result.mealEntry]
                      : result.mealEntries,
                  activityId,
                  verb: "Logged",
                }),
            });
          })
        ),
      repeat_meal: (params) =>
        provide(
          Effect.gen(function* () {
            const fromDateKey = yield* ownerDay.resolveDate({
              date: params.fromDate,
              allowFuture: false,
            });
            const source = yield* services.openPlan(fromDateKey);
            const fromMeal = yield* ownerDay.findMeal({
              plan: source.plan,
              meal: params.fromMeal,
            });
            const sourceEntries = (yield* services.dayEntries(
              fromDateKey
            )).entries.filter((entry) => entry.mealId === fromMeal.id);
            if (!Array.isReadonlyArrayNonEmpty(sourceEntries)) {
              return yield* refuse({
                reason: "invalid-input",
                message: `${fromMeal.name} on ${fromDateKey} has no entries to repeat.`,
              });
            }
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            const { plan } = yield* services.openPlan(dateKey);
            const resolved = yield* ownerDay.resolveMeal({
              plan,
              dateKey,
              meal: params.meal ?? fromMeal.name,
              time: undefined,
            });
            const mealEntryIds = sourceEntries.map((entry) => entry.id);
            return yield* runToolWrite({
              tool: "repeat_meal",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { ...params, mealEntryIds },
              success: LoggedMeal,
              write: _refusals(
                mealEntries.copyToMeal({
                  input: { dateKey, mealId: resolved.meal.id, mealEntryIds },
                })
              ),
              respond: ({ result, activityId }) =>
                services.loggedMeal({
                  dateKey,
                  plan,
                  mealId: resolved.meal.id,
                  mealName: resolved.meal.name,
                  resolvedFrom: resolved.resolvedFrom,
                  recorded: result.mealEntries,
                  activityId,
                  verb: `Repeated ${fromMeal.name} from ${fromDateKey}:`,
                }),
            });
          })
        ),
      log_weight: (params) =>
        provide(
          Effect.gen(function* () {
            const kilograms = yield* _inRange({
              value: params.kilograms,
              min: MinWeightKilograms,
              max: MaxWeightKilograms,
              what: "The weight",
              unit: "kg",
            });
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            return yield* runToolWrite({
              tool: "log_weight",
              idempotencyKey: params.idempotencyKey,
              params,
              success: SavedWeight,
              write: _refusals(
                bodyWeights.save({
                  input: { dateKey, weightKilograms: String(kilograms) },
                })
              ),
              respond: ({ activityId }) =>
                Effect.succeed({
                  date: dateKey,
                  weightKilograms: kilograms,
                  activityId,
                  replayed: false,
                  summary: `Recorded ${kilograms} kg on ${dateKey}. Undo with activity ${activityId}.`,
                }),
            });
          })
        ),
      add_water: (params) =>
        provide(
          Effect.gen(function* () {
            if (
              !Number.isInteger(params.servings) ||
              params.servings < 1 ||
              params.servings > MaxWaterServings
            ) {
              return yield* refuse({
                reason: "amount-out-of-range",
                message: `servings must be a whole number from 1 to ${MaxWaterServings} (250 ml each); got ${params.servings}.`,
              });
            }
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            return yield* runToolWrite({
              tool: "add_water",
              idempotencyKey: params.idempotencyKey,
              params,
              success: AddedWater,
              write: _refusals(
                Effect.gen(function* () {
                  const { day } = yield* services.openPlan(dateKey);
                  const current =
                    day._tag === "OpenedDay"
                      ? (day.dailyLog.waterServings ?? 0)
                      : 0;
                  return yield* dailyLogs.setWaterServings({
                    input: {
                      dateKey,
                      waterServings: current + params.servings,
                    },
                  });
                })
              ),
              respond: ({ result, activityId }) => {
                const total =
                  result instanceof ChangedWaterServings
                    ? (result.dailyLog.waterServings ?? params.servings)
                    : params.servings;
                return Effect.succeed({
                  date: dateKey,
                  addedServings: params.servings,
                  waterServings: total,
                  activityId,
                  replayed: false,
                  summary: `Added ${params.servings * 250} ml of water on ${dateKey}; the day is at ${total} servings (${total * 250} ml). Undo with activity ${activityId}.`,
                });
              },
            });
          })
        ),
      record_event: (params) =>
        provide(
          Effect.gen(function* () {
            const owner = yield* ownerDay.now;
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            const event = yield* services.recordableByName(params.event);
            return yield* runToolWrite({
              tool: "record_event",
              idempotencyKey: params.idempotencyKey,
              params,
              success: RecordedEvent,
              write: _refusals(
                Effect.gen(function* () {
                  if (dateKey === owner.todayDateKey) {
                    yield* recordedEvents.recordNow({
                      input: { recordableEventId: event.id },
                    });
                    return;
                  }
                  yield* recordedEvents.recordOnPastDay({
                    input: { recordableEventId: event.id, dateKey },
                  });
                })
              ),
              respond: ({ activityId }) =>
                Effect.succeed({
                  date: dateKey,
                  event: event.name,
                  activityId,
                  replayed: false,
                  summary: `Recorded ${event.name} on ${dateKey}. Undo with activity ${activityId}.`,
                }),
            });
          })
        ),
      create_food: (params) =>
        provide(
          Effect.gen(function* () {
            const name = params.name.trim();
            const brand =
              params.brand === undefined || params.brand.trim() === ""
                ? undefined
                : params.brand.trim();
            if (
              name === "" ||
              name.length > 120 ||
              (brand?.length ?? 0) > 120
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message:
                  "A food needs a name, and name and brand may have at most 120 characters each.",
              });
            }
            const macros = [
              ["energyKcal", params.energyKcal, 950],
              ["proteinGrams", params.proteinGrams, 100],
              ["carbsGrams", params.carbsGrams, 100],
              ["fatGrams", params.fatGrams, 100],
              ["fiberGrams", params.fiberGrams, 100],
              ["sugarGrams", params.sugarGrams, 100],
              ["saturatedFatGrams", params.saturatedFatGrams, 100],
              ["saltGrams", params.saltGrams, 100],
            ] as const;
            const invalid = macros.filter(
              ([, value, max]) =>
                value !== undefined &&
                (!Number.isFinite(value) || value < 0 || value > max)
            );
            if (Array.isReadonlyArrayNonEmpty(invalid)) {
              return yield* refuse({
                reason: "amount-out-of-range",
                message: `Values per 100 g are out of range: ${invalid
                  .map(
                    ([field, value, max]) => `${field} ${value} (0 to ${max})`
                  )
                  .join(", ")}. Check the label.`,
              });
            }
            if (
              params.proteinGrams + params.carbsGrams + params.fatGrams >
              105
            ) {
              return yield* refuse({
                reason: "amount-out-of-range",
                message:
                  "Protein, carbs and fat add up to more than 100 g per 100 g. Check that the label values are per 100 g, not per serving.",
              });
            }
            if (
              (params.servingName === undefined) !==
              (params.servingGrams === undefined)
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message:
                  "Give servingName and servingGrams together, or neither.",
              });
            }
            const unit = params.per === "100 ml" ? "ml" : "g";
            const servingGrams =
              params.servingGrams === undefined
                ? undefined
                : yield* _inRange({
                    value: params.servingGrams,
                    min: 0,
                    max: 2000,
                    what: "The serving size",
                    unit,
                  });
            const existing = (yield* foods.list().pipe(Effect.orDie)).filter(
              (food) => sameFood({ food, name, brand })
            );
            if (
              Array.isReadonlyArrayNonEmpty(existing) &&
              params.confirmedDistinct !== true
            ) {
              return yield* refuse({
                reason: "duplicate-food",
                message: `The catalog already has ${existing
                  .map(
                    (food) =>
                      `${food.name}${food.brand === undefined ? "" : ` (${food.brand})`} foodId ${food.id}`
                  )
                  .join(
                    "; "
                  )}. Log that food instead. Only if the owner confirms this is a different product, call again with confirmedDistinct true.`,
              });
            }
            const optional = (value: number | undefined) =>
              value === undefined ? undefined : String(value);
            return yield* runToolWrite({
              tool: "create_food",
              idempotencyKey: params.idempotencyKey,
              params,
              success: CreatedFood,
              write: _refusals(
                foods.create({
                  input: {
                    name,
                    ...(brand === undefined ? {} : { brand }),
                    nutritionReference: { amount: "100", unit },
                    energyKcal: String(params.energyKcal),
                    proteinGrams: String(params.proteinGrams),
                    carbsGrams: String(params.carbsGrams),
                    fatGrams: String(params.fatGrams),
                    ...(params.fiberGrams === undefined
                      ? {}
                      : { fiberGrams: optional(params.fiberGrams) }),
                    ...(params.sugarGrams === undefined
                      ? {}
                      : { sugarGrams: optional(params.sugarGrams) }),
                    ...(params.saturatedFatGrams === undefined
                      ? {}
                      : {
                          saturatedFatGrams: optional(params.saturatedFatGrams),
                        }),
                    ...(params.saltGrams === undefined
                      ? {}
                      : { saltGrams: optional(params.saltGrams) }),
                    portions:
                      params.servingName === undefined ||
                      servingGrams === undefined
                        ? []
                        : [
                            {
                              name: params.servingName.trim(),
                              size: { amount: String(servingGrams), unit },
                            },
                          ],
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.succeed({
                  food: foodMatch({ food: result.food, lastLogged: null }),
                  activityId,
                  replayed: false,
                  summary: `Added ${result.food.name}${result.food.brand === undefined ? "" : ` (${result.food.brand})`} to the catalog. Undo with activity ${activityId}.`,
                }),
            });
          })
        ),
      edit_entry: (params) =>
        provide(
          Effect.gen(function* () {
            const entry = yield* services.ownEntry(params.entryId);
            const amountGiven =
              params.grams !== undefined ||
              params.milliliters !== undefined ||
              params.portion !== undefined;
            if (entry.kind === "catalog") {
              if (!amountGiven) {
                return yield* refuse({
                  reason: "invalid-input",
                  message:
                    "Give the new amount as grams, milliliters or portion (with count), and amountAccuracy.",
                });
              }
              if (params.amountAccuracy === undefined) {
                return yield* refuse({
                  reason: "invalid-input",
                  message:
                    "Say whether the new amount is measured or estimated with amountAccuracy.",
                });
              }
              const food = yield* services.findFood(entry.foodId);
              const quantity = yield* services.catalogQuantity({
                food,
                input: params,
              });
              return yield* runToolWrite({
                tool: "edit_entry",
                idempotencyKey: params.idempotencyKey,
                params,
                success: ChangedEntry,
                write: _refusals(
                  mealEntries.revise({
                    input: {
                      mealEntryId: entry.id,
                      quantity,
                      quantityAccuracy: params.amountAccuracy,
                    },
                  })
                ),
                respond: ({ result, activityId }) =>
                  services.changedEntry({
                    entry: result.mealEntry,
                    previous: result.previousMealEntry,
                    activityId,
                    verb: "Changed",
                  }),
              });
            }
            const nutrientGiven = NutrientNames.some(
              (name) => params[name] !== undefined
            );
            if (nutrientGiven && params.nutrientAccuracy === undefined) {
              return yield* refuse({
                reason: "invalid-input",
                message:
                  "Say whether the new values are recorded or estimated with nutrientAccuracy.",
              });
            }
            const given = yield* _oneOffValues(params);
            const estimated = params.nutrientAccuracy === "estimated";
            const nutrient = (field: NutrientName) => {
              const value = given[field];
              return value === undefined
                ? entry.nutrients[field]
                : nutrientValue({ value, estimated });
            };
            const name = (params.name ?? entry.name).trim();
            if (name === "" || name.length > 120) {
              return yield* refuse({
                reason: "invalid-input",
                message: "The name must have 1 to 120 characters.",
              });
            }
            return yield* runToolWrite({
              tool: "edit_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              success: ChangedEntry,
              write: _refusals(
                mealEntries.reviseOneOff({
                  input: {
                    mealEntryId: entry.id,
                    name,
                    amountDescription: (
                      params.amountDescription ?? entry.amountDescription
                    ).slice(0, 120),
                    note: entry.note,
                    nutrients: {
                      energyKcal: nutrient("energyKcal"),
                      proteinGrams: nutrient("proteinGrams"),
                      carbsGrams: nutrient("carbsGrams"),
                      fatGrams: nutrient("fatGrams"),
                      fiberGrams: nutrient("fiberGrams"),
                      sugarGrams: nutrient("sugarGrams"),
                      saturatedFatGrams: nutrient("saturatedFatGrams"),
                      saltGrams: nutrient("saltGrams"),
                    },
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                services.changedEntry({
                  entry: result.mealEntry,
                  previous: result.previousMealEntry,
                  activityId,
                  verb: "Changed",
                }),
            });
          })
        ),
      delete_entry: (params) =>
        provide(
          Effect.gen(function* () {
            const entry = yield* services.ownEntry(params.entryId);
            return yield* runToolWrite({
              tool: "delete_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              success: ChangedEntry,
              write: _refusals(
                mealEntries.delete({ input: { mealEntryId: entry.id } })
              ),
              respond: ({ result, activityId }) =>
                services.changedEntry({
                  entry: result.mealEntry,
                  previous: null,
                  activityId,
                  verb: "Deleted",
                }),
            });
          })
        ),
      undo: (params) =>
        provide(
          Effect.gen(function* () {
            const caller = yield* CurrentCaller;
            const target =
              params.activityId === undefined
                ? yield* SqlSchema.findAll({
                    Request: Schema.Struct({}),
                    Result: UndoTargetRow,
                    execute: () => sql`
                      SELECT id FROM mai_server_activity
                      WHERE caller_id = ${caller.id}
                        AND undo_state = 'available'
                        AND undone_by_id IS NULL
                        AND undoes_id IS NULL
                      ORDER BY id DESC LIMIT 1
                    `,
                  })({}).pipe(
                    Effect.orDie,
                    Effect.map((rows) =>
                      Option.map(Array.head(rows), (row) => row.id)
                    )
                  )
                : Option.some(params.activityId);
            if (Option.isNone(target)) {
              return yield* refuse({
                reason: "nothing-to-undo",
                message: "This connection has no write left to undo.",
              });
            }
            if (!Number.isInteger(target.value) || target.value < 1) {
              return yield* refuse({
                reason: "unknown-activity",
                message: "activityId must be a positive whole number.",
              });
            }
            const activityId = ActivityId.make(target.value);
            return yield* runToolWrite({
              tool: "undo",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { activityId },
              success: UndoneWrite,
              write: _refusals(
                activityLog.undo({ input: { activityId } }).pipe(
                  Effect.catchTag("UndoRefused", (error) =>
                    Effect.fail(
                      refuse({
                        reason:
                          error.reason === "not-own-write"
                            ? "not-allowed"
                            : "undo-refused",
                        message: error.message,
                      })
                    )
                  )
                )
              ),
              respond: ({ result, activityId: undoActivityId }) => {
                const text = pushText(result.undone);
                return Effect.succeed({
                  undoneActivityId: result.undone.id,
                  undone: `${text.title}: ${text.body}`,
                  activityId: undoActivityId,
                  replayed: false,
                  summary: `Undid activity ${result.undone.id} (${text.body}). Undo activity ${undoActivityId} to redo it.`,
                });
              },
            });
          })
        ),
    };
  })
);

export const McpToolsLayer = Layer.mergeAll(ReadToolsLayer, WriteToolsLayer);
