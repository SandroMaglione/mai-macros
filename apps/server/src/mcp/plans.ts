import { ToolRefused } from "@mai/api/mcp/errors";
import type { ToolRefusalReason } from "@mai/api/mcp/errors";
import { PlanList, SavedPlan, SetDayPlanResult } from "@mai/api/mcp/tools";
import type {
  CreatePlan,
  EditPlan,
  PlanView,
  SetDayPlan,
} from "@mai/api/mcp/tools";
import { DefaultPlanTargetRules } from "@mai/nutrition/domain";
import type { Plan, PlanMeal, PlanTargetRules } from "@mai/nutrition/domain";
import {
  NutrientNames,
  getPlanNutrientTargets,
} from "@mai/nutrition/reporting";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionStore } from "@mai/nutrition/services/store";
import { Array, Effect, Order, Predicate } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import { normalizeText } from "./text-matching.ts";
import { runToolWrite } from "./tool-writes.ts";
import { mealViews, targetsOf, totalsOf } from "./views.ts";

const MaxPlanNameLength = 60;
const MaxMealNameLength = 40;
const MaxMeals = 10;
const MaxTargetGrams = 1000;

const PlanRefusals: Record<
  string,
  { readonly reason: ToolRefusalReason; readonly message: string }
> = {
  PlanNotFound: {
    reason: "unknown-plan",
    message: "No plan has this id. list_plans lists the plans.",
  },
  PlanNameAlreadyExists: {
    reason: "plan-name-taken",
    message:
      "Another plan has this name, or the plan is in use and its new version needs a new name. Choose a different name.",
  },
  PlanMealNameAlreadyExists: {
    reason: "invalid-input",
    message: "Each meal name may appear only once in a plan.",
  },
  CannotChangeLoggedDayPlan: {
    reason: "meal-moves-needed",
    message:
      "Some of the day's entries would have no meal in the new plan. Give a move in mealMoves for every meal with entries.",
  },
  InvalidMealMove: {
    reason: "unknown-meal",
    message:
      "A move names a meal the new plan does not have, or moves the same meal twice.",
  },
};

const _planRefusals = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catch((error) => {
      if (error instanceof ToolRefused) {
        return Effect.fail(error);
      }
      const refusal =
        PlanRefusals[
          Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
            ? error._tag
            : ""
        ];
      return refusal === undefined
        ? Effect.die(error)
        : Effect.fail(refuse(refusal));
    })
  );

const _sortedMeals = (plan: Plan): readonly PlanMeal[] =>
  Array.sort(
    plan.meals,
    Order.mapInput(Order.Number, (meal: PlanMeal) => meal.position)
  );

export const planView = (options: {
  readonly plan: Plan;
  readonly active: boolean;
  readonly inUse: boolean;
}): PlanView => ({
  planId: options.plan.id,
  name: options.plan.name,
  active: options.active,
  inUse: options.inUse,
  meals: _sortedMeals(options.plan).map((meal) => meal.name),
  targets: getPlanNutrientTargets({ plan: options.plan }).map((target) => ({
    nutrient: target.nutrientName,
    target: Math.round(target.amount * 10) / 10,
    semantics: target.semantics,
  })),
});

const _targetsText = (view: PlanView) =>
  view.targets
    .map(
      (target) =>
        `${target.nutrient} ${target.semantics === "minimum" ? "at least" : "at most"} ${target.target}`
    )
    .join(", ");

const _checkName = (name: string) => {
  const trimmed = name.trim();
  return trimmed === "" || trimmed.length > MaxPlanNameLength
    ? Effect.fail(
        refuse({
          reason: "invalid-input",
          message: `A plan needs a name of at most ${MaxPlanNameLength} characters.`,
        })
      )
    : Effect.succeed(trimmed);
};

const _checkMeals = (meals: readonly string[]) => {
  const trimmed = meals.map((meal) => meal.trim());
  const duplicate = trimmed.find(
    (meal, index) =>
      trimmed.findIndex(
        (candidate) => normalizeText(candidate) === normalizeText(meal)
      ) !== index
  );
  if (
    !Array.isReadonlyArrayNonEmpty(trimmed) ||
    trimmed.length > MaxMeals ||
    trimmed.some((meal) => meal === "" || meal.length > MaxMealNameLength)
  ) {
    return Effect.fail(
      refuse({
        reason: "invalid-input",
        message: `A plan needs 1 to ${MaxMeals} meals, each with a name of at most ${MaxMealNameLength} characters.`,
      })
    );
  }
  return duplicate === undefined
    ? Effect.succeed(trimmed)
    : Effect.fail(
        refuse({
          reason: "invalid-input",
          message: `The meal "${duplicate}" is named twice. Each meal of a plan needs its own name.`,
        })
      );
};

const _checkTargets = (
  targets: readonly (readonly [string, number | null | undefined])[]
) => {
  const invalid = targets.filter(
    ([, value]) =>
      value !== undefined &&
      value !== null &&
      !(Number.isFinite(value) && value >= 0 && value <= MaxTargetGrams)
  );
  return Array.isReadonlyArrayNonEmpty(invalid)
    ? Effect.fail(
        refuse({
          reason: "amount-out-of-range",
          message: `Targets are grams per day from 0 to ${MaxTargetGrams}; out of range: ${invalid
            .map(([field, value]) => `${field} ${value}`)
            .join(", ")}.`,
        })
      )
    : Effect.void;
};

const _optionalTargets = (targets: {
  readonly fiberTargetGrams: number | undefined;
  readonly sugarTargetGrams: number | undefined;
  readonly saturatedFatTargetGrams: number | undefined;
  readonly saltTargetGrams: number | undefined;
}) => ({
  ...(targets.fiberTargetGrams === undefined
    ? {}
    : { fiberTargetGrams: String(targets.fiberTargetGrams) }),
  ...(targets.sugarTargetGrams === undefined
    ? {}
    : { sugarTargetGrams: String(targets.sugarTargetGrams) }),
  ...(targets.saturatedFatTargetGrams === undefined
    ? {}
    : { saturatedFatTargetGrams: String(targets.saturatedFatTargetGrams) }),
  ...(targets.saltTargetGrams === undefined
    ? {}
    : { saltTargetGrams: String(targets.saltTargetGrams) }),
});

const _planTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const store = yield* NutritionStore;
    const mealPlans = yield* MealPlans;
    const dailyLogs = yield* DailyLogs;
    const ownerDay = yield* OwnerDay;

    const allPlans = store.listPlans.pipe(Effect.orDie);

    const activePlanId = store
      .findActiveMealPlanSelectionById("active-meal-plan")
      .pipe(
        Effect.map((rows) => rows[0]?.planId ?? null),
        Effect.orDie
      );

    const planInUse = (plan: Plan) =>
      Effect.gen(function* () {
        const days = yield* store.findDailyLogsByPlan(plan.id);
        if (Array.isReadonlyArrayNonEmpty(days)) {
          return true;
        }
        const entries = yield* store.countMealEntriesByMealIds(
          plan.meals.map((meal) => meal.id)
        );
        return entries > 0;
      }).pipe(Effect.orDie);

    const sameName = (names: {
      readonly left: string;
      readonly right: string;
    }) => normalizeText(names.left) === normalizeText(names.right);

    const resolvePlan = (input: string) =>
      Effect.gen(function* () {
        const plans = yield* allPlans;
        const wanted = input.trim();
        const byId = plans.find((plan) => plan.id === wanted);
        if (byId !== undefined) {
          return byId;
        }
        const exact = plans.filter((plan) => plan.name === wanted);
        const loose = plans.filter((plan) =>
          sameName({ left: plan.name, right: wanted })
        );
        const [match] = exact.length === 1 ? exact : loose;
        if (match !== undefined && (exact.length === 1 || loose.length === 1)) {
          return match;
        }
        return yield* refuse({
          reason: "unknown-plan",
          message: Array.isReadonlyArrayNonEmpty(plans)
            ? `No single plan is called "${wanted}". The plans are: ${plans
                .map((plan) => plan.name)
                .join(", ")}.`
            : "The owner has no meal plan yet. Create one with create_plan.",
        });
      });

    const nameTaken = (options: {
      readonly name: string;
      readonly except: Plan | null;
    }) =>
      Effect.gen(function* () {
        const plans = yield* allPlans;
        const taken = plans.find(
          (plan) =>
            plan.id !== options.except?.id &&
            sameName({ left: plan.name, right: options.name })
        );
        if (taken !== undefined) {
          return yield* refuse({
            reason: "plan-name-taken",
            message: `There is already a plan called ${taken.name}. Choose another name, or use that plan.`,
          });
        }
      });

    return {
      list_plans: () =>
        services.answer(PlanList)(
          Effect.gen(function* () {
            const plans = yield* allPlans;
            const active = yield* activePlanId;
            const views = yield* Effect.forEach(plans, (plan) =>
              Effect.map(planInUse(plan), (inUse) =>
                planView({ plan, active: plan.id === active, inUse })
              )
            );
            return { plans: views };
          })
        ),

      create_plan: (params: Tool.Parameters<typeof CreatePlan>) =>
        services.answer(SavedPlan)(
          Effect.gen(function* () {
            const name = yield* _checkName(params.name);
            const meals = yield* _checkMeals(params.meals);
            yield* _checkTargets([
              ["proteinTargetGrams", params.proteinTargetGrams],
              ["carbsTargetGrams", params.carbsTargetGrams],
              ["fatTargetGrams", params.fatTargetGrams],
              ["fiberTargetGrams", params.fiberTargetGrams],
              ["sugarTargetGrams", params.sugarTargetGrams],
              ["saturatedFatTargetGrams", params.saturatedFatTargetGrams],
              ["saltTargetGrams", params.saltTargetGrams],
            ]);
            yield* nameTaken({ name, except: null });
            const targetRules: PlanTargetRules = {
              ...DefaultPlanTargetRules,
              ...params.targetSemantics,
            };
            return yield* runToolWrite({
              tool: "create_plan",
              idempotencyKey: params.idempotencyKey,
              params,
              success: SavedPlan,
              write: _planRefusals(
                mealPlans.create({
                  input: {
                    name,
                    meals: meals.map((meal) => ({ name: meal })),
                    proteinTargetGrams: String(params.proteinTargetGrams),
                    carbsTargetGrams: String(params.carbsTargetGrams),
                    fatTargetGrams: String(params.fatTargetGrams),
                    ..._optionalTargets({
                      fiberTargetGrams: params.fiberTargetGrams,
                      sugarTargetGrams: params.sugarTargetGrams,
                      saturatedFatTargetGrams: params.saturatedFatTargetGrams,
                      saltTargetGrams: params.saltTargetGrams,
                    }),
                    targetRules,
                    makeActive: false,
                  },
                })
              ),
              respond: ({ result, activityId }) => {
                const view = planView({
                  plan: result.plan,
                  active: false,
                  inUse: false,
                });
                return Effect.succeed({
                  plan: view,
                  previousPlanId: null,
                  activityId,
                  replayed: false,
                  summary: `Created the plan ${view.name} with ${view.meals.join(", ")}; targets: ${_targetsText(view)}. No day uses it yet: put it on a day with set_day_plan. To reverse it, call undo with activityId ${activityId}.`,
                });
              },
            });
          })
        ),

      edit_plan: (params: Tool.Parameters<typeof EditPlan>) =>
        services.answer(SavedPlan)(
          Effect.gen(function* () {
            const plan = yield* resolvePlan(params.plan);
            const name =
              params.name === undefined
                ? plan.name
                : yield* _checkName(params.name);
            const currentMeals = _sortedMeals(plan).map((meal) => meal.name);
            const meals =
              params.meals === undefined
                ? currentMeals
                : yield* _checkMeals(params.meals);
            yield* _checkTargets([
              ["proteinTargetGrams", params.proteinTargetGrams],
              ["carbsTargetGrams", params.carbsTargetGrams],
              ["fatTargetGrams", params.fatTargetGrams],
              ["fiberTargetGrams", params.fiberTargetGrams],
              ["sugarTargetGrams", params.sugarTargetGrams],
              ["saturatedFatTargetGrams", params.saturatedFatTargetGrams],
              ["saltTargetGrams", params.saltTargetGrams],
            ]);
            const optional = (target: {
              readonly given: number | null | undefined;
              readonly current: number | undefined;
            }) =>
              target.given === undefined
                ? target.current
                : target.given === null
                  ? undefined
                  : target.given;
            const targets = {
              proteinTargetGrams:
                params.proteinTargetGrams ?? plan.proteinTargetGrams,
              carbsTargetGrams:
                params.carbsTargetGrams ?? plan.carbsTargetGrams,
              fatTargetGrams: params.fatTargetGrams ?? plan.fatTargetGrams,
              fiberTargetGrams: optional({
                given: params.fiberTargetGrams,
                current: plan.fiberTargetGrams,
              }),
              sugarTargetGrams: optional({
                given: params.sugarTargetGrams,
                current: plan.sugarTargetGrams,
              }),
              saturatedFatTargetGrams: optional({
                given: params.saturatedFatTargetGrams,
                current: plan.saturatedFatTargetGrams,
              }),
              saltTargetGrams: optional({
                given: params.saltTargetGrams,
                current: plan.saltTargetGrams,
              }),
            };
            const targetRules: PlanTargetRules = {
              ...plan.targetRules,
              ...params.targetSemantics,
            };
            const unchanged =
              name === plan.name &&
              meals.join("\u0000") === currentMeals.join("\u0000") &&
              targets.proteinTargetGrams === plan.proteinTargetGrams &&
              targets.carbsTargetGrams === plan.carbsTargetGrams &&
              targets.fatTargetGrams === plan.fatTargetGrams &&
              targets.fiberTargetGrams === plan.fiberTargetGrams &&
              targets.sugarTargetGrams === plan.sugarTargetGrams &&
              targets.saturatedFatTargetGrams ===
                plan.saturatedFatTargetGrams &&
              targets.saltTargetGrams === plan.saltTargetGrams &&
              NutrientNames.every(
                (nutrient) =>
                  targetRules[nutrient] === plan.targetRules[nutrient]
              );
            if (unchanged) {
              return yield* refuse({
                reason: "invalid-input",
                message: `This would not change ${plan.name}. Give the name, meals or targets that change.`,
              });
            }
            const inUse = yield* planInUse(plan);
            if (inUse && sameName({ left: name, right: plan.name })) {
              return yield* refuse({
                reason: "plan-name-taken",
                message: `Diary days use ${plan.name}, so the edit saves a new version, and the new version needs a new name, such as "${plan.name} 2". The days that used ${plan.name} keep it.`,
              });
            }
            yield* nameTaken({ name, except: plan });
            const wasActive = (yield* activePlanId) === plan.id;
            const mealInputs = meals.map((meal) => {
              const existing = plan.meals.find((candidate) =>
                sameName({ left: candidate.name, right: meal })
              );
              return existing === undefined
                ? { name: meal }
                : { id: existing.id, name: meal };
            });
            return yield* runToolWrite({
              tool: "edit_plan",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { ...params, planId: plan.id },
              success: SavedPlan,
              write: _planRefusals(
                mealPlans.revise({
                  input: {
                    planId: plan.id,
                    name,
                    meals: mealInputs,
                    proteinTargetGrams: String(targets.proteinTargetGrams),
                    carbsTargetGrams: String(targets.carbsTargetGrams),
                    fatTargetGrams: String(targets.fatTargetGrams),
                    ..._optionalTargets(targets),
                    targetRules,
                    makeActive: wasActive,
                  },
                })
              ),
              respond: ({ result, activityId }) => {
                const forked = result.plan.id !== plan.id;
                const view = planView({
                  plan: result.plan,
                  active: wasActive,
                  inUse: false,
                });
                const what = forked
                  ? `Saved ${view.name} as a new version of ${plan.name}; the days that used ${plan.name} keep it. No day uses ${view.name} yet: put it on a day with set_day_plan.`
                  : `Updated ${view.name}.`;
                return Effect.succeed({
                  plan: view,
                  previousPlanId: forked ? plan.id : null,
                  activityId,
                  replayed: false,
                  summary: `${what} Meals: ${view.meals.join(", ")}; targets: ${_targetsText(view)}.${wasActive ? ` It is the active plan new days start with.` : ""} To reverse it, call undo with activityId ${activityId}.`,
                });
              },
            });
          })
        ),

      set_day_plan: (params: Tool.Parameters<typeof SetDayPlan>) =>
        services.answer(SetDayPlanResult)(
          Effect.gen(function* () {
            const owner = yield* ownerDay.now;
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: true,
            });
            const plan = yield* resolvePlan(params.plan);
            const current = yield* services.openPlan(dateKey);
            const { entries } = yield* services.dayEntries(dateKey);
            const moves = yield* Effect.forEach(
              params.mealMoves ?? [],
              (move) =>
                Effect.gen(function* () {
                  const from = yield* ownerDay.findMeal({
                    plan: current.plan,
                    meal: move.from,
                  });
                  const to = yield* ownerDay.findMeal({
                    plan,
                    meal: move.to,
                  });
                  return { from, to };
                })
            );
            const twice = moves.find(
              (move, index) =>
                moves.findIndex(
                  (candidate) => candidate.from.id === move.from.id
                ) !== index
            );
            if (twice !== undefined) {
              return yield* refuse({
                reason: "invalid-input",
                message: `${twice.from.name} has more than one move. Give each meal one move.`,
              });
            }
            if (
              current.plan.id === plan.id &&
              !Array.isReadonlyArrayNonEmpty(moves)
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message: `${dateKey} already uses ${plan.name}.`,
              });
            }
            const entriesIn = (meal: PlanMeal) =>
              entries.filter((entry) => entry.mealId === meal.id).length;
            const stranded = _sortedMeals(current.plan).filter(
              (meal) =>
                entriesIn(meal) > 0 &&
                !plan.meals.some((candidate) => candidate.id === meal.id) &&
                !moves.some((move) => move.from.id === meal.id)
            );
            if (Array.isReadonlyArrayNonEmpty(stranded)) {
              return yield* refuse({
                reason: "meal-moves-needed",
                message: `${dateKey} has entries in ${stranded
                  .map((meal) => {
                    const count = entriesIn(meal);
                    return `${meal.name} (${count} ${count === 1 ? "entry" : "entries"})`;
                  })
                  .join(
                    ", "
                  )}, which ${plan.name} does not have. Call again with mealMoves saying where each goes; the meals of ${plan.name} are: ${_sortedMeals(
                  plan
                )
                  .map((meal) => meal.name)
                  .join(", ")}.`,
              });
            }
            const realMoves = moves.filter(
              (move) => move.from.id !== move.to.id
            );
            const movedEntries = entries.filter((entry) =>
              realMoves.some((move) => move.from.id === entry.mealId)
            ).length;
            const isToday = dateKey === owner.todayDateKey;
            const wasActive = (yield* activePlanId) === plan.id;
            const activate = isToday && !wasActive;
            return yield* runToolWrite({
              tool: "set_day_plan",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: {
                dateKey,
                planId: plan.id,
                mealMoves: realMoves.map((move) => ({
                  fromMealId: move.from.id,
                  toMealId: move.to.id,
                })),
              },
              success: SetDayPlanResult,
              write: _planRefusals(
                Effect.gen(function* () {
                  const changed = yield* dailyLogs.changePlan({
                    input: {
                      dateKey,
                      planId: plan.id,
                      mealMoves: realMoves.map((move) => ({
                        fromMealId: move.from.id,
                        toMealId: move.to.id,
                      })),
                    },
                  });
                  if (activate) {
                    yield* mealPlans.setActive({ input: { planId: plan.id } });
                  }
                  return changed;
                })
              ),
              respond: ({ activityId }) =>
                Effect.gen(function* () {
                  const after = yield* services.dayEntries(dateKey);
                  const owned = yield* services.ownedIds(after.entries);
                  const breakdown = totalsOf({
                    entries: after.entries,
                    foods: after.foods,
                  });
                  const changesPlan = current.plan.id !== plan.id;
                  const movedText = Array.isReadonlyArrayNonEmpty(realMoves)
                    ? `; moved ${realMoves
                        .map((move) => `${move.from.name} to ${move.to.name}`)
                        .join(
                          ", "
                        )} (${movedEntries} ${movedEntries === 1 ? "entry" : "entries"}, unchanged)`
                    : "";
                  return {
                    date: dateKey,
                    planName: plan.name,
                    previousPlanName: changesPlan ? current.plan.name : null,
                    movedEntries,
                    active: activate || wasActive,
                    meals: mealViews({
                      plan,
                      entries: after.entries,
                      foods: after.foods,
                      owned,
                      timeOf: yield* ownerDay.localTime,
                    }),
                    targets: targetsOf({ plan, breakdown }),
                    activityId,
                    replayed: false,
                    summary: `${dateKey} ${changesPlan ? `now uses ${plan.name} instead of ${current.plan.name}` : `keeps ${plan.name}`}${movedText}.${activate ? ` ${plan.name} is now the active plan, which the next days start with.` : ""} To reverse it, call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),
    };
  });

export const planReadTools = (services: ToolServices) =>
  Effect.map(_planTools(services), (tools) => ({
    list_plans: tools.list_plans,
  }));

export const planWriteTools = (services: ToolServices) =>
  Effect.map(_planTools(services), (tools) => ({
    create_plan: tools.create_plan,
    edit_plan: tools.edit_plan,
    set_day_plan: tools.set_day_plan,
  }));
