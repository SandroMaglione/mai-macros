import { Food, FoodId } from "@mai/nutrition/domain";
import {
  ExportedFoodCatalog,
  FoodCatalogImportCandidate,
  FoodCatalogImportSelectionError,
  FoodCatalogImportSelectionErrorReason,
  FoodCatalogIntegrityError,
  FoodCatalogIntegrityErrorReason,
  FoodCatalogTransfersInputSchemas,
  ImportedFoodCatalog,
  MaiFoodCatalogV1,
  PreviewedFoodCatalogImport,
} from "@mai/nutrition/services/food-catalog-transfer";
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

const FoodCatalogIntegrityErrorWire = dataClass({
  schema: Schema.TaggedStruct("FoodCatalogIntegrityError", {
    detail: Schema.String,
    reason: FoodCatalogIntegrityErrorReason,
  }),
  self: FoodCatalogIntegrityError,
});

const FoodCatalogImportSelectionErrorWire = dataClass({
  schema: Schema.TaggedStruct("FoodCatalogImportSelectionError", {
    detail: Schema.String,
    foodId: FoodId,
    reason: FoodCatalogImportSelectionErrorReason,
  }),
  self: FoodCatalogImportSelectionError,
});

const ExportedFoodCatalogWire = dataClass({
  schema: Schema.TaggedStruct("ExportedFoodCatalog", {
    catalog: MaiFoodCatalogV1,
    json: Schema.String,
  }),
  self: ExportedFoodCatalog,
});

const PreviewedFoodCatalogImportWire = dataClass({
  schema: Schema.TaggedStruct("PreviewedFoodCatalogImport", {
    candidates: Schema.Array(FoodCatalogImportCandidate),
    catalog: MaiFoodCatalogV1,
  }),
  self: PreviewedFoodCatalogImport,
});

const ImportedFoodCatalogWire = dataClass({
  schema: Schema.TaggedStruct("ImportedFoodCatalog", {
    catalog: MaiFoodCatalogV1,
    importedFoods: Schema.Array(Food),
  }),
  self: ImportedFoodCatalog,
});

export const FoodCatalogTransfersRpcs = RpcGroup.make(
  Rpc.make("FoodCatalogTransfers.exportToJson", {
    success: ExportedFoodCatalogWire,
    error: Schema.Union([FoodCatalogIntegrityErrorWire, Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("FoodCatalogTransfers.importSelectedFromJson", {
    payload: Schema.toEncoded(
      FoodCatalogTransfersInputSchemas.importSelectedFromJson
    ),
    success: ImportedFoodCatalogWire,
    error: Schema.Union([
      FoodCatalogImportSelectionErrorWire,
      FoodCatalogIntegrityErrorWire,
      Store,
      Invalid,
    ]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("FoodCatalogTransfers.previewImportFromJson", {
    payload: Schema.toEncoded(
      FoodCatalogTransfersInputSchemas.previewImportFromJson
    ),
    success: PreviewedFoodCatalogImportWire,
    error: Schema.Union([FoodCatalogIntegrityErrorWire, Store, Invalid]),
  }).annotate(RequiredScope, "read")
);
