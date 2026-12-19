import {
  CatalogMealEntry,
  FoodId,
  FoodPortionId,
  LoggedFoodQuantity,
  MealEntry,
  MealEntryId,
  MealId,
  OneOffMealEntry,
  QuantityAccuracy,
} from "@mai/nutrition/domain";
import { MealRepeatSuggestion } from "@mai/nutrition/meal-repeats";
import {
  CopiedMealEntries,
  CreatedMealEntry,
  DeletedMealEntry,
  FoodNotFound,
  FoodPortionNotFound,
  MealEntriesInputSchemas,
  MealEntryNotFound,
  MealNotFound,
  RevisedMealEntry,
} from "@mai/nutrition/services/meal-entries";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  NutritionStoreErrorWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";
import { NoMealPlansWire } from "./daily-logs.ts";
import { IncompatibleFoodMeasurementWire } from "./foods.ts";

const Store = NutritionStoreErrorWire;
const Invalid = SchemaErrorWire;
const payload = Schema.toEncoded;

const FoodNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("FoodNotFound", { foodId: FoodId }),
  self: FoodNotFound,
});

const FoodPortionNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("FoodPortionNotFound", {
    foodId: FoodId,
    portionId: FoodPortionId,
  }),
  self: FoodPortionNotFound,
});

const MealEntryNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("MealEntryNotFound", {
    mealEntryId: MealEntryId,
  }),
  self: MealEntryNotFound,
});

const MealNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("MealNotFound", { mealId: MealId }),
  self: MealNotFound,
});

const CreatedOneOffMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("CreatedMealEntry", {
    mealEntry: OneOffMealEntry,
  }),
  self: CreatedMealEntry<OneOffMealEntry>,
});

const RevisedOneOffMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("RevisedMealEntry", {
    mealEntry: OneOffMealEntry,
    previousMealEntry: OneOffMealEntry,
  }),
  self: RevisedMealEntry<OneOffMealEntry>,
});

const CreatedCatalogMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("CreatedMealEntry", {
    mealEntry: CatalogMealEntry,
  }),
  self: CreatedMealEntry<CatalogMealEntry>,
});

const RevisedCatalogMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("RevisedMealEntry", {
    mealEntry: CatalogMealEntry,
    previousMealEntry: CatalogMealEntry,
  }),
  self: RevisedMealEntry<CatalogMealEntry>,
});

const RevisedMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("RevisedMealEntry", {
    mealEntry: MealEntry,
    previousMealEntry: MealEntry,
  }),
  self: RevisedMealEntry,
});

const CopiedMealEntriesWire = dataClass({
  schema: Schema.TaggedStruct("CopiedMealEntries", {
    mealEntries: Schema.Array(MealEntry),
  }),
  self: CopiedMealEntries,
});

const DeletedMealEntryWire = dataClass({
  schema: Schema.TaggedStruct("DeletedMealEntry", { mealEntry: MealEntry }),
  self: DeletedMealEntry,
});

export const MealFoodUsage = Schema.Struct({
  foodId: FoodId,
  latestQuantity: LoggedFoodQuantity,
  latestUsedAt: Schema.DateTimeUtcFromMillis,
  meals: Schema.Array(
    Schema.Struct({
      latestQuantity: LoggedFoodQuantity,
      latestQuantityAccuracy: QuantityAccuracy,
      latestUsedAt: Schema.DateTimeUtcFromMillis,
      mealId: MealId,
    })
  ),
});

export const MealEntriesRpcs = RpcGroup.make(
  Rpc.make("MealEntries.createOneOff", {
    payload: payload(MealEntriesInputSchemas.createOneOff),
    success: CreatedOneOffMealEntryWire,
    error: Schema.Union([MealNotFoundWire, NoMealPlansWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.reviseOneOff", {
    payload: payload(MealEntriesInputSchemas.reviseOneOff),
    success: RevisedOneOffMealEntryWire,
    error: Schema.Union([MealEntryNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.listOneOffHistory", {
    success: Schema.Array(OneOffMealEntry),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealEntries.listForDay", {
    payload: payload(MealEntriesInputSchemas.listForDay),
    success: Schema.mutable(Schema.Array(MealEntry)),
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealEntries.listFoodUsage", {
    success: Schema.mutable(Schema.Array(MealFoodUsage)),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealEntries.create", {
    payload: payload(MealEntriesInputSchemas.create),
    success: CreatedCatalogMealEntryWire,
    error: Schema.Union([
      FoodNotFoundWire,
      FoodPortionNotFoundWire,
      IncompatibleFoodMeasurementWire,
      MealNotFoundWire,
      NoMealPlansWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.revise", {
    payload: payload(MealEntriesInputSchemas.revise),
    success: RevisedCatalogMealEntryWire,
    error: Schema.Union([
      FoodNotFoundWire,
      FoodPortionNotFoundWire,
      IncompatibleFoodMeasurementWire,
      MealEntryNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.copyToMeal", {
    payload: payload(MealEntriesInputSchemas.copyToMeal),
    success: CopiedMealEntriesWire,
    error: Schema.Union([
      MealEntryNotFoundWire,
      MealNotFoundWire,
      NoMealPlansWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.listRepeatSuggestions", {
    payload: payload(MealEntriesInputSchemas.listRepeatSuggestions),
    success: Schema.mutable(Schema.Array(MealRepeatSuggestion)),
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("MealEntries.setEatenAt", {
    payload: payload(MealEntriesInputSchemas.setEatenAt),
    success: RevisedMealEntryWire,
    error: Schema.Union([MealEntryNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("MealEntries.delete", {
    payload: payload(MealEntriesInputSchemas.delete),
    success: DeletedMealEntryWire,
    error: Schema.Union([MealEntryNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent")
);
