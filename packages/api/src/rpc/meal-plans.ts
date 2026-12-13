import { DailyLog, Plan, PlanId } from "@mai/nutrition/domain";
import {
  CreatedMealPlan,
  MealPlansInputSchemas,
  PlanMealNameAlreadyExists,
  PlanNameAlreadyExists,
  PlanNotFound,
  RevisedMealPlan,
  SetActiveMealPlan,
} from "@mai/nutrition/services/meal-plans";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  NutritionStoreErrorWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";

const Store = NutritionStoreErrorWire;
const Invalid = SchemaErrorWire;
const payload = Schema.toEncoded;

export const PlanNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("PlanNotFound", { planId: PlanId }),
  self: PlanNotFound,
});

const PlanNameAlreadyExistsWire = dataClass({
  schema: Schema.TaggedStruct("PlanNameAlreadyExists", { name: Schema.String }),
  self: PlanNameAlreadyExists,
});

const PlanMealNameAlreadyExistsWire = dataClass({
  schema: Schema.TaggedStruct("PlanMealNameAlreadyExists", {
    name: Schema.String,
  }),
  self: PlanMealNameAlreadyExists,
});

const CreatedMealPlanWire = dataClass({
  schema: Schema.TaggedStruct("CreatedMealPlan", { plan: Plan }),
  self: CreatedMealPlan,
});

const RevisedMealPlanWire = dataClass({
  schema: Schema.TaggedStruct("RevisedMealPlan", {
    dailyLog: Schema.NullOr(DailyLog),
    plan: Plan,
    previousPlan: Plan,
  }),
  self: RevisedMealPlan,
});

const SetActiveMealPlanWire = dataClass({
  schema: Schema.TaggedStruct("SetActiveMealPlan", { plan: Plan }),
  self: SetActiveMealPlan,
});

export const MealPlansRpcs = RpcGroup.make(
  Rpc.make("MealPlans.list", {
    success: Schema.Array(Plan),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealPlans.get", {
    payload: payload(MealPlansInputSchemas.get),
    success: Plan,
    error: Schema.Union([Store, PlanNotFoundWire, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealPlans.create", {
    payload: payload(MealPlansInputSchemas.create),
    success: CreatedMealPlanWire,
    error: Schema.Union([
      Store,
      PlanMealNameAlreadyExistsWire,
      PlanNameAlreadyExistsWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "admin"),
  Rpc.make("MealPlans.revise", {
    payload: payload(MealPlansInputSchemas.revise),
    success: RevisedMealPlanWire,
    error: Schema.Union([
      Store,
      PlanMealNameAlreadyExistsWire,
      PlanNameAlreadyExistsWire,
      PlanNotFoundWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "admin"),
  Rpc.make("MealPlans.setActive", {
    payload: payload(MealPlansInputSchemas.setActive),
    success: SetActiveMealPlanWire,
    error: Schema.Union([Store, PlanNotFoundWire, Invalid]),
  }).annotate(RequiredScope, "admin")
);
