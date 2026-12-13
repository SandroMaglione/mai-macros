import {
  Food,
  FoodId,
  FoodNutritionCorrections,
  FoodPortion,
  FoodPortionId,
  FoodPrice,
  FoodPriceId,
  MeasurementUnit,
} from "@mai/nutrition/domain";
import { IncompatibleFoodMeasurement } from "@mai/nutrition/measurements";
import {
  AddedFoodPortion,
  AddedFoodPrice,
  AppDefaultFoodEditNotAllowed,
  CatalogNutritionCorrectionNotAllowed,
  CopiedFood,
  CreatedFood,
  EditedFood,
  EditedFoodPortion,
  EditedFoodPrice,
  FoodDeletionNotAllowed,
  FoodEditPreview,
  FoodEditUsage,
  FoodNotFound,
  FoodPortionEditPreview,
  FoodPortionNameAlreadyExists,
  FoodPortionNotFound,
  FoodPriceNotFound,
  FoodsInputSchemas,
  RemovedFoodPortion,
  RemovedFoodPrice,
  SelectedCurrentFoodPrice,
  UsedFoodPortionMutationNotAllowed,
} from "@mai/nutrition/services/foods";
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

export const FoodNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("FoodNotFound", { foodId: FoodId }),
  self: FoodNotFound,
});

const FoodDeletionNotAllowedWire = dataClass({
  schema: Schema.TaggedStruct("FoodDeletionNotAllowed", { foodId: FoodId }),
  self: FoodDeletionNotAllowed,
});

const AppDefaultFoodEditNotAllowedWire = dataClass({
  schema: Schema.TaggedStruct("AppDefaultFoodEditNotAllowed", {
    foodId: FoodId,
  }),
  self: AppDefaultFoodEditNotAllowed,
});

const CatalogNutritionCorrectionNotAllowedWire = dataClass({
  schema: Schema.TaggedStruct("CatalogNutritionCorrectionNotAllowed", {
    foodId: FoodId,
  }),
  self: CatalogNutritionCorrectionNotAllowed,
});

const FoodPortionNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("FoodPortionNotFound", {
    foodId: FoodId,
    portionId: FoodPortionId,
  }),
  self: FoodPortionNotFound,
});

const FoodPriceNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("FoodPriceNotFound", {
    foodId: FoodId,
    priceId: FoodPriceId,
  }),
  self: FoodPriceNotFound,
});

const FoodPortionNameAlreadyExistsWire = dataClass({
  schema: Schema.TaggedStruct("FoodPortionNameAlreadyExists", {
    foodId: FoodId,
    name: Schema.String,
  }),
  self: FoodPortionNameAlreadyExists,
});

const UsedFoodPortionMutationNotAllowedWire = dataClass({
  schema: Schema.TaggedStruct("UsedFoodPortionMutationNotAllowed", {
    foodId: FoodId,
    operation: Schema.Literal("remove"),
    portionId: FoodPortionId,
  }),
  self: UsedFoodPortionMutationNotAllowed,
});

export const IncompatibleFoodMeasurementWire = dataClass({
  schema: Schema.TaggedStruct("IncompatibleFoodMeasurement", {
    sourceUnit: MeasurementUnit,
    targetUnit: MeasurementUnit,
  }),
  self: IncompatibleFoodMeasurement,
});

const CreatedFoodWire = dataClass({
  schema: Schema.TaggedStruct("CreatedFood", { food: Food }),
  self: CreatedFood,
});

const CopiedFoodWire = dataClass({
  schema: Schema.TaggedStruct("CopiedFood", { food: Food, sourceFood: Food }),
  self: CopiedFood,
});

const EditedFoodWire = dataClass({
  schema: Schema.TaggedStruct("EditedFood", {
    food: Food,
    previousFood: Food,
    revisedMealEntryCount: Schema.Number,
  }),
  self: EditedFood,
});

const AddedFoodPortionWire = dataClass({
  schema: Schema.TaggedStruct("AddedFoodPortion", {
    food: Food,
    portion: FoodPortion,
  }),
  self: AddedFoodPortion,
});

const EditedFoodPortionWire = dataClass({
  schema: Schema.TaggedStruct("EditedFoodPortion", {
    food: Food,
    portion: FoodPortion,
    previousPortion: FoodPortion,
    revisedMealEntryCount: Schema.Number,
  }),
  self: EditedFoodPortion,
});

const RemovedFoodPortionWire = dataClass({
  schema: Schema.TaggedStruct("RemovedFoodPortion", {
    food: Food,
    portion: FoodPortion,
  }),
  self: RemovedFoodPortion,
});

const AddedFoodPriceWire = dataClass({
  schema: Schema.TaggedStruct("AddedFoodPrice", {
    food: Food,
    price: FoodPrice,
  }),
  self: AddedFoodPrice,
});

const EditedFoodPriceWire = dataClass({
  schema: Schema.TaggedStruct("EditedFoodPrice", {
    food: Food,
    price: FoodPrice,
    previousPrice: FoodPrice,
  }),
  self: EditedFoodPrice,
});

const RemovedFoodPriceWire = dataClass({
  schema: Schema.TaggedStruct("RemovedFoodPrice", {
    food: Food,
    price: FoodPrice,
  }),
  self: RemovedFoodPrice,
});

const SelectedCurrentFoodPriceWire = dataClass({
  schema: Schema.TaggedStruct("SelectedCurrentFoodPrice", {
    food: Food,
    price: Schema.NullOr(FoodPrice),
  }),
  self: SelectedCurrentFoodPrice,
});

export const SetNutritionCorrectionsInput = Schema.Struct({
  foodId: FoodId,
  corrections: FoodNutritionCorrections,
});

const payload = Schema.toEncoded;

export const FoodsRpcs = RpcGroup.make(
  Rpc.make("Foods.deleteUnused", {
    payload: payload(FoodsInputSchemas.deleteUnused),
    success: Schema.Struct({ food: Food }),
    error: Schema.Union([
      FoodDeletionNotAllowedWire,
      FoodNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("Foods.setNutritionCorrections", {
    payload: payload(SetNutritionCorrectionsInput),
    success: Food,
    error: Schema.Union([
      CatalogNutritionCorrectionNotAllowedWire,
      FoodNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.list", {
    success: Schema.Array(Food),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.get", {
    payload: payload(FoodsInputSchemas.get),
    success: Food,
    error: Schema.Union([FoodNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.getMany", {
    payload: payload(FoodsInputSchemas.getMany),
    success: Schema.mutable(Schema.Array(Food)),
    error: Schema.Union([FoodNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.inspectEdit", {
    payload: payload(FoodsInputSchemas.inspectEdit),
    success: FoodEditUsage,
    error: Schema.Union([FoodNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.create", {
    payload: payload(FoodsInputSchemas.create),
    success: CreatedFoodWire,
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("Foods.copy", {
    payload: payload(FoodsInputSchemas.copy),
    success: CopiedFoodWire,
    error: Schema.Union([FoodNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("Foods.previewFoodDetailsEdit", {
    payload: payload(FoodsInputSchemas.previewFoodDetailsEdit),
    success: FoodEditPreview,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.editFoodDetails", {
    payload: payload(FoodsInputSchemas.editFoodDetails),
    success: EditedFoodWire,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.previewFoodMassVolumeConversionEdit", {
    payload: payload(FoodsInputSchemas.previewFoodMassVolumeConversionEdit),
    success: FoodEditPreview,
    error: Schema.Union([
      FoodNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.setFoodMassVolumeConversion", {
    payload: payload(FoodsInputSchemas.setFoodMassVolumeConversion),
    success: EditedFoodWire,
    error: Schema.Union([
      FoodNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.addFoodPortion", {
    payload: payload(FoodsInputSchemas.addFoodPortion),
    success: AddedFoodPortionWire,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      FoodPortionNameAlreadyExistsWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("Foods.previewFoodPortionEdit", {
    payload: payload(FoodsInputSchemas.previewFoodPortionEdit),
    success: FoodPortionEditPreview,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      FoodPortionNameAlreadyExistsWire,
      FoodPortionNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Foods.editFoodPortionEverywhere", {
    payload: payload(FoodsInputSchemas.editFoodPortionEverywhere),
    success: EditedFoodPortionWire,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      FoodPortionNameAlreadyExistsWire,
      FoodPortionNotFoundWire,
      IncompatibleFoodMeasurementWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.removeUnusedFoodPortion", {
    payload: payload(FoodsInputSchemas.removeUnusedFoodPortion),
    success: RemovedFoodPortionWire,
    error: Schema.Union([
      AppDefaultFoodEditNotAllowedWire,
      FoodNotFoundWire,
      FoodPortionNotFoundWire,
      Store,
      Invalid,
      UsedFoodPortionMutationNotAllowedWire,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("Foods.addFoodPrice", {
    payload: payload(FoodsInputSchemas.addFoodPrice),
    success: AddedFoodPriceWire,
    error: Schema.Union([FoodNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.editFoodPrice", {
    payload: payload(FoodsInputSchemas.editFoodPrice),
    success: EditedFoodPriceWire,
    error: Schema.Union([
      FoodNotFoundWire,
      FoodPriceNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.removeFoodPrice", {
    payload: payload(FoodsInputSchemas.removeFoodPrice),
    success: RemovedFoodPriceWire,
    error: Schema.Union([
      FoodNotFoundWire,
      FoodPriceNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Foods.selectCurrentFoodPrice", {
    payload: payload(FoodsInputSchemas.selectCurrentFoodPrice),
    success: SelectedCurrentFoodPriceWire,
    error: Schema.Union([
      FoodNotFoundWire,
      FoodPriceNotFoundWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log")
);
