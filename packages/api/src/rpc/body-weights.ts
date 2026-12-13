import { BodyWeightEntry, DateKey } from "@mai/nutrition/domain";
import {
  BodyWeightEntryNotFound,
  BodyWeightsInputSchemas,
  DeletedBodyWeightEntry,
  ImportedBodyWeightEntries,
  InvalidBodyWeightBatchImport,
  SavedBodyWeightEntry,
} from "@mai/nutrition/services/body-weights";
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

const BodyWeightEntryNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("BodyWeightEntryNotFound", { dateKey: DateKey }),
  self: BodyWeightEntryNotFound,
});

const InvalidBodyWeightBatchImportWire = dataClass({
  schema: Schema.TaggedStruct("InvalidBodyWeightBatchImport", {
    line: Schema.NullOr(Schema.String),
    lineNumber: Schema.NullOr(Schema.Number),
    reason: Schema.Literals([
      "empty-input",
      "invalid-date",
      "invalid-line",
      "invalid-weight",
    ]),
  }),
  self: InvalidBodyWeightBatchImport,
});

const SavedBodyWeightEntryWire = dataClass({
  schema: Schema.TaggedStruct("SavedBodyWeightEntry", {
    bodyWeightEntry: BodyWeightEntry,
    previousBodyWeightEntry: Schema.NullOr(BodyWeightEntry),
  }),
  self: SavedBodyWeightEntry,
});

const ImportedBodyWeightEntriesWire = dataClass({
  schema: Schema.TaggedStruct("ImportedBodyWeightEntries", {
    savedBodyWeightEntries: Schema.Array(SavedBodyWeightEntryWire),
  }),
  self: ImportedBodyWeightEntries,
});

const DeletedBodyWeightEntryWire = dataClass({
  schema: Schema.TaggedStruct("DeletedBodyWeightEntry", {
    bodyWeightEntry: BodyWeightEntry,
  }),
  self: DeletedBodyWeightEntry,
});

export const BodyWeightsRpcs = RpcGroup.make(
  Rpc.make("BodyWeights.findByDate", {
    payload: payload(BodyWeightsInputSchemas.findByDate),
    success: Schema.NullOr(BodyWeightEntry),
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("BodyWeights.list", {
    success: Schema.Array(BodyWeightEntry),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("BodyWeights.listRange", {
    payload: payload(BodyWeightsInputSchemas.listRange),
    success: Schema.Array(BodyWeightEntry),
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("BodyWeights.save", {
    payload: payload(BodyWeightsInputSchemas.save),
    success: SavedBodyWeightEntryWire,
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("BodyWeights.importBatch", {
    payload: payload(BodyWeightsInputSchemas.importBatch),
    success: ImportedBodyWeightEntriesWire,
    error: Schema.Union([InvalidBodyWeightBatchImportWire, Store, Invalid]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("BodyWeights.delete", {
    payload: payload(BodyWeightsInputSchemas.delete),
    success: DeletedBodyWeightEntryWire,
    error: Schema.Union([BodyWeightEntryNotFoundWire, Store, Invalid]),
  }).annotate(RequiredScope, "agent")
);
