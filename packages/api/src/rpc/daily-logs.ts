import { DailyLog, DateKey, MealId, Plan } from "@mai/nutrition/domain";
import {
  CannotChangeLoggedDayPlan,
  CannotRemoveLoggedDay,
  ChangedDayMode,
  ChangedDayPlan,
  ChangedWaterServings,
  DailyLogNotFound,
  DailyLogsInputSchemas,
  InvalidMealMove,
  NoMealPlans,
  OpenedDay,
  RemovedDay,
  UnrecordedDay,
} from "@mai/nutrition/services/daily-logs";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  NutritionStoreErrorWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";
import { PlanNotFoundWire } from "./meal-plans.ts";

const Store = NutritionStoreErrorWire;
const Invalid = SchemaErrorWire;
const payload = Schema.toEncoded;

export const NoMealPlansWire = dataClass({
  schema: Schema.TaggedStruct("NoMealPlans", { dateKey: DateKey }),
  self: NoMealPlans,
});

const CannotChangeLoggedDayPlanWire = dataClass({
  schema: Schema.TaggedStruct("CannotChangeLoggedDayPlan", {
    dateKey: DateKey,
  }),
  self: CannotChangeLoggedDayPlan,
});

const InvalidMealMoveWire = dataClass({
  schema: Schema.TaggedStruct("InvalidMealMove", {
    dateKey: DateKey,
    mealId: MealId,
  }),
  self: InvalidMealMove,
});

const CannotRemoveLoggedDayWire = dataClass({
  schema: Schema.TaggedStruct("CannotRemoveLoggedDay", { dateKey: DateKey }),
  self: CannotRemoveLoggedDay,
});

const DailyLogNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("DailyLogNotFound", { dateKey: DateKey }),
  self: DailyLogNotFound,
});

export const OpenedDayWire = dataClass({
  schema: Schema.TaggedStruct("OpenedDay", {
    dailyLog: DailyLog,
    plans: Schema.Array(Plan),
    selectedPlan: Plan,
  }),
  self: OpenedDay,
});

export const UnrecordedDayWire = dataClass({
  schema: Schema.TaggedStruct("UnrecordedDay", {
    dateKey: DateKey,
    plans: Schema.Array(Plan),
    selectedPlan: Plan,
  }),
  self: UnrecordedDay,
});

const ChangedDayPlanWire = dataClass({
  schema: Schema.TaggedStruct("ChangedDayPlan", {
    dailyLog: DailyLog,
    plans: Schema.Array(Plan),
    selectedPlan: Plan,
  }),
  self: ChangedDayPlan,
});

const ChangedDayModeWire = dataClass({
  schema: Schema.TaggedStruct("ChangedDayMode", { dailyLog: DailyLog }),
  self: ChangedDayMode,
});

const ChangedWaterServingsWire = dataClass({
  schema: Schema.TaggedStruct("ChangedWaterServings", { dailyLog: DailyLog }),
  self: ChangedWaterServings,
});

const RemovedDayWire = dataClass({
  schema: Schema.TaggedStruct("RemovedDay", {
    day: UnrecordedDayWire,
    dailyLog: DailyLog,
  }),
  self: RemovedDay,
});

export const DailyLogsRpcs = RpcGroup.make(
  Rpc.make("DailyLogs.open", {
    payload: payload(DailyLogsInputSchemas.open),
    success: Schema.Union([OpenedDayWire, UnrecordedDayWire]),
    error: Schema.Union([NoMealPlansWire, Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("DailyLogs.create", {
    payload: payload(DailyLogsInputSchemas.create),
    success: OpenedDayWire,
    error: Schema.Union([Store, PlanNotFoundWire, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("DailyLogs.remove", {
    payload: payload(DailyLogsInputSchemas.remove),
    success: RemovedDayWire,
    error: Schema.Union([
      CannotRemoveLoggedDayWire,
      DailyLogNotFoundWire,
      NoMealPlansWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("DailyLogs.openOrCreate", {
    payload: payload(DailyLogsInputSchemas.openOrCreate),
    success: OpenedDayWire,
    error: Schema.Union([NoMealPlansWire, Store, PlanNotFoundWire, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("DailyLogs.setMode", {
    payload: payload(DailyLogsInputSchemas.setMode),
    success: ChangedDayModeWire,
    error: Schema.Union([NoMealPlansWire, Store, Invalid]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("DailyLogs.setWaterServings", {
    payload: payload(DailyLogsInputSchemas.setWaterServings),
    success: ChangedWaterServingsWire,
    error: Schema.Union([NoMealPlansWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("DailyLogs.changePlan", {
    payload: payload(DailyLogsInputSchemas.changePlan),
    success: ChangedDayPlanWire,
    error: Schema.Union([
      CannotChangeLoggedDayPlanWire,
      InvalidMealMoveWire,
      Store,
      PlanNotFoundWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log")
);
