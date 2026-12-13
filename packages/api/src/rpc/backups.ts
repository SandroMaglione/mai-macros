import { Version004CustomPlanMeals } from "@mai/nutrition/migrations";
import {
  BackupIntegrityError,
  BackupIntegrityErrorReason,
  BackupsInputSchemas,
  ExportedBackup,
  ImportedBackup,
  MaiBackupV1,
} from "@mai/nutrition/services/backup";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import { AppDataStoreErrorWire, SchemaErrorWire, dataClass } from "../wire.ts";

const BackupIntegrityErrorWire = dataClass({
  schema: Schema.TaggedStruct("BackupIntegrityError", {
    detail: Schema.String,
    reason: BackupIntegrityErrorReason,
  }),
  self: BackupIntegrityError,
});

const CustomPlanMealsMigrationErrorWire = dataClass({
  schema: Schema.TaggedStruct("CustomPlanMealsMigrationError", {
    detail: Schema.String,
  }),
  self: Version004CustomPlanMeals.CustomPlanMealsMigrationError,
});

const ExportedBackupWire = dataClass({
  schema: Schema.TaggedStruct("ExportedBackup", {
    backup: MaiBackupV1,
    json: Schema.String,
  }),
  self: ExportedBackup,
});

const ImportedBackupWire = dataClass({
  schema: Schema.TaggedStruct("ImportedBackup", { backup: MaiBackupV1 }),
  self: ImportedBackup,
});

export const BackupsRpcs = RpcGroup.make(
  Rpc.make("Backups.exportToJson", {
    success: ExportedBackupWire,
    error: Schema.Union([
      AppDataStoreErrorWire,
      BackupIntegrityErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Backups.importFromJson", {
    payload: Schema.toEncoded(BackupsInputSchemas.importFromJson),
    success: ImportedBackupWire,
    error: Schema.Union([
      AppDataStoreErrorWire,
      BackupIntegrityErrorWire,
      CustomPlanMealsMigrationErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "admin")
);
