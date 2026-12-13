import { describeRemoteFailure } from "@mai/api/client/failure";
import { Backup, Domain, FoodCatalogTransfer } from "@mai/nutrition";
import { BackupFileTransfer, FoodCatalogShare, Gzip } from "@mai/services";
import { Machine } from "@typeonce/effect-machine";
import {
  Array,
  DateTime,
  Effect,
  HashSet,
  Match,
  Option,
  Schema,
} from "effect";

import { DataCounts } from "./services/device-data.ts";
import { ServerData } from "./services/server-data.ts";

export const BackupImportMimeTypes = [
  "application/gzip",
  "application/json",
  "application/octet-stream",
  "application/x-gzip",
  "text/plain",
] as const;

export const GzipFileMimeType = "application/gzip";
export const GzipFileUti = "org.gnu.gnu-zip-archive";

const _decodeMobileJsonFile = ({
  bytes,
  fileName,
}: {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}) =>
  Effect.gen(function* () {
    const gzip = yield* Gzip.Gzip;

    return fileName.toLowerCase().endsWith(".gz") || Gzip.isGzipBytes({ bytes })
      ? yield* gzip.gunzipText({
          bytes,
        })
      : yield* gzip.bytesToText({
          bytes,
        });
  });

const _backupErrorMessage = ({ error }: { readonly error: unknown }) => {
  const remote = describeRemoteFailure(error);
  if (Option.isSome(remote)) {
    return `${remote.value.title}. ${remote.value.message}`;
  }
  if (error instanceof BackupFileTransfer.BackupFileTransferError) {
    return error.detail;
  }

  if (error instanceof Gzip.GzipError) {
    return error.detail;
  }

  if (error instanceof FoodCatalogShare.FoodCatalogShareDecodeError) {
    return error.detail;
  }

  if (error instanceof FoodCatalogTransfer.FoodCatalogImportSelectionError) {
    return error.detail;
  }

  if (error instanceof FoodCatalogTransfer.FoodCatalogIntegrityError) {
    return error.detail;
  }

  return error instanceof Error && error.message !== ""
    ? error.message
    : "The backup action could not finish.";
};

export const BackupExportStates = Machine.state({
  fields: { backupName: Schema.String },
  states: {
    Idle: {},
    Exporting: {},
    Failed: { fields: { message: Schema.NonEmptyString } },
    Success: { fields: { message: Schema.NonEmptyString } },
  },
});

export const BackupExportEvents = Machine.events({
  ChangeBackupName: { backupName: Schema.String },
  ExportBackup: {},
});

export const BackupExportMachine = Machine.make({
  id: "BackupExport",
  root: BackupExportStates,
  events: BackupExportEvents,
  timers: { exportBackupSuccess: "3 seconds" },
  effects: {
    exportBackup: (backupName: string) =>
      Effect.gen(function* () {
        const backups = yield* Backup.Backups;
        const fileTransfers = yield* BackupFileTransfer.BackupFileTransfer;
        const gzip = yield* Gzip.Gzip;
        const exportedBackup = yield* backups.exportToJson();
        const exportedAt = DateTime.formatIso(
          exportedBackup.backup.source.exportedAt
        );
        const baseName =
          backupName.trim() === "" ? "mai-backup" : backupName.trim();
        const sanitizedName = baseName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
        const fileNamePrefix =
          sanitizedName.trim() === "" ? "mai-backup" : sanitizedName;
        const fileName = `${fileNamePrefix}-format-v${exportedBackup.backup.formatVersion}-db-v${exportedBackup.backup.source.databaseVersion}-${exportedAt.slice(0, 10)}.json.gz`;
        const bytes = yield* gzip.gzipText({
          text: exportedBackup.json,
        });

        yield* fileTransfers.shareFile({
          bytes,
          dialogTitle: "Export backup",
          fileName,
          mimeType: GzipFileMimeType,
          uti: GzipFileUti,
        });

        return {
          fileName,
          message: `Downloaded the server's data. Opened share options for ${fileName}.`,
        };
      }),
  },
}).handle({
  root: { backupName: "" },
  initial: { target: "Idle" },
  on: {
    ChangeBackupName: {
      update: { root: ({ event }) => ({ backupName: event.backupName }) },
    },
  },
  states: {
    Idle: { on: { ExportBackup: { target: "Exporting" } } },
    Exporting: {
      invoke: {
        src: "exportBackup",
        input: ({ root }) => root.backupName,
        onDone: {
          target: "Success",
          data: ({ output }) => ({ message: output.message }),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({ message: _backupErrorMessage({ error }) }),
        },
      },
    },
    Failed: { on: { ExportBackup: { target: "Exporting" } } },
    Success: {
      invoke: { src: "exportBackupSuccess", onDone: { target: "Idle" } },
    },
  },
});

const FileBackupCounts = Schema.fromJsonString(
  Schema.Struct({
    integrity: Schema.Struct({
      counts: Schema.Struct({
        foods: Schema.Int,
        mealEntries: Schema.Int,
        bodyWeightEntries: Schema.optional(Schema.Int),
        dailyLogs: Schema.Int,
        plans: Schema.Int,
        recordedEvents: Schema.optional(Schema.Int),
      }),
    }),
  })
);

export class NotABackupFile extends Schema.TaggedError<NotABackupFile>()(
  "NotABackupFile",
  { message: Schema.String }
) {}

export const BackupImportStates = Machine.state({
  states: {
    Idle: {},
    PickingFile: {},
    Failed: { fields: { message: Schema.NonEmptyString } },
    Success: { fields: { message: Schema.NonEmptyString } },
    Selected: {
      fields: {
        fileName: Schema.String,
        json: Schema.String,
        fileCounts: DataCounts,
      },
      states: {
        LoadingServerCounts: {},
        Confirming: {
          fields: {
            serverCounts: DataCounts,
            message: Schema.NullOr(Schema.String),
          },
        },
        Importing: { fields: { serverCounts: DataCounts } },
      },
    },
  },
});

export const BackupImportEvents = Machine.events({
  ImportFile: {},
  Confirm: {},
  Cancel: {},
});

export const BackupImportMachine = Machine.make({
  id: "BackupImport",
  root: BackupImportStates,
  events: BackupImportEvents,
  timers: { importBackupSuccess: "4 seconds" },
  effects: {
    pickBackupFile: Effect.gen(function* () {
      const fileTransfers = yield* BackupFileTransfer.BackupFileTransfer;
      const pickedFile = yield* fileTransfers.pickFile({
        mimeTypes: BackupImportMimeTypes,
      });

      return yield* Match.value(pickedFile).pipe(
        Match.tagsExhaustive({
          BackupFilePickCanceled: () =>
            Effect.succeed({ _tag: "Canceled" as const }),
          PickedBackupFile: Effect.fnUntraced(function* (pickedFile) {
            const json = yield* _decodeMobileJsonFile({
              bytes: pickedFile.bytes,
              fileName: pickedFile.fileName,
            });
            const { integrity } = yield* Schema.decodeEffect(FileBackupCounts)(
              json
            ).pipe(
              Effect.mapError(
                () =>
                  new NotABackupFile({
                    message:
                      "This file is not a Mai backup. Choose a file exported from Mai.",
                  })
              )
            );

            return {
              _tag: "Picked" as const,
              fileName: pickedFile.fileName,
              json,
              fileCounts: {
                foods: integrity.counts.foods,
                mealEntries: integrity.counts.mealEntries,
                bodyWeightEntries: integrity.counts.bodyWeightEntries ?? 0,
                dailyLogs: integrity.counts.dailyLogs,
                plans: integrity.counts.plans,
                recordedEvents: integrity.counts.recordedEvents ?? 0,
              },
            };
          }),
        })
      );
    }),
    loadServerCounts: Effect.gen(function* () {
      const server = yield* ServerData;
      return yield* server.counts;
    }),
    replaceServerData: (json: string) =>
      Effect.gen(function* () {
        const server = yield* ServerData;
        yield* server.replaceAll(json);
      }),
  },
}).handle({
  initial: { target: "Idle" },
  states: {
    Idle: { on: { ImportFile: { target: "PickingFile" } } },
    PickingFile: {
      invoke: {
        src: "pickBackupFile",
        onDone: {
          branches: [{ target: "Idle" }, { target: "Selected" }],
          resolve: ({ output, select }) =>
            Match.value(output).pipe(
              Match.tagsExhaustive({
                Canceled: () => select.target("Idle"),
                Picked: ({ fileName, json, fileCounts }) =>
                  select.target("Selected", {
                    data: { fileName, json, fileCounts },
                  }),
              })
            ),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({
            message:
              error instanceof NotABackupFile
                ? error.message
                : _backupErrorMessage({ error }),
          }),
        },
      },
    },
    Failed: { on: { ImportFile: { target: "PickingFile" } } },
    Success: {
      on: { ImportFile: { target: "PickingFile" } },
      invoke: { src: "importBackupSuccess", onDone: { target: "Idle" } },
    },
    Selected: {
      initial: { target: "Selected.LoadingServerCounts" },
      on: { Cancel: { target: "Idle" } },
      states: {
        LoadingServerCounts: {
          invoke: {
            src: "loadServerCounts",
            onDone: {
              target: "Selected.Confirming",
              data: ({ output }) => ({ serverCounts: output, message: null }),
            },
            onFailure: {
              target: "Failed",
              data: ({ error }) => ({ message: error.message }),
            },
          },
        },
        Confirming: {
          on: {
            Confirm: {
              target: "Selected.Importing",
              data: ({ state }) => ({ serverCounts: state.serverCounts }),
            },
          },
        },
        Importing: {
          invoke: {
            src: "replaceServerData",
            input: ({ ancestors }) => ancestors.Selected.json,
            onDone: {
              target: "Success",
              data: ({ ancestors }) => ({
                message: `Replaced the server's data with ${ancestors.Selected.fileName}.`,
              }),
            },
            onFailure: {
              target: "Selected.Confirming",
              data: ({ state, error }) => ({
                serverCounts: state.serverCounts,
                message: error.message,
              }),
            },
          },
        },
      },
    },
  },
});

export const CatalogExportStates = Machine.state({
  states: {
    Idle: {},
    ExportingCatalog: {},
    Failed: { fields: { message: Schema.NonEmptyString } },
    Success: { fields: { message: Schema.NonEmptyString } },
  },
});

export const CatalogExportEvents = Machine.events({ ExportCatalog: {} });

export const CatalogExportMachine = Machine.make({
  id: "CatalogExport",
  root: CatalogExportStates,
  events: CatalogExportEvents,
  timers: { exportCatalogSuccess: "3 seconds" },
  effects: {
    exportCatalog: Effect.gen(function* () {
      const fileTransfers = yield* BackupFileTransfer.BackupFileTransfer;
      const transfers = yield* FoodCatalogTransfer.FoodCatalogTransfers;
      const gzip = yield* Gzip.Gzip;
      const exportedCatalog = yield* transfers.exportToJson();
      const exportedAt = DateTime.formatIso(
        exportedCatalog.catalog.source.exportedAt
      );
      const fileName = `mai-food-catalog-format-v${exportedCatalog.catalog.formatVersion}-db-v${exportedCatalog.catalog.source.databaseVersion}-${exportedAt.slice(0, 10)}.json.gz`;
      const bytes = yield* gzip.gzipText({
        text: exportedCatalog.json,
      });

      yield* fileTransfers.shareFile({
        bytes,
        dialogTitle: "Export food catalog",
        fileName,
        mimeType: GzipFileMimeType,
        uti: GzipFileUti,
      });

      return {
        message: `Downloaded the catalog. Opened share options for ${fileName}.`,
      };
    }),
  },
}).handle({
  initial: { target: "Idle" },
  states: {
    Idle: { on: { ExportCatalog: { target: "ExportingCatalog" } } },
    ExportingCatalog: {
      invoke: {
        src: "exportCatalog",
        onDone: {
          target: "Success",
          data: ({ output }) => ({ message: output.message }),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({ message: _backupErrorMessage({ error }) }),
        },
      },
    },
    Failed: { on: { ExportCatalog: { target: "ExportingCatalog" } } },
    Success: {
      invoke: { src: "exportCatalogSuccess", onDone: { target: "Idle" } },
    },
  },
});

export const CatalogImportStates = Machine.state({
  states: {
    Idle: {},
    ImportingPreview: {},
    PreviewFailed: { fields: { message: Schema.NonEmptyString } },
    CatalogPreview: {
      fields: {
        catalogJson: Schema.String,
        previewCandidates: Schema.Array(
          FoodCatalogTransfer.FoodCatalogImportCandidate
        ),
        selectedFoodIds: Schema.HashSet(Domain.FoodId),
      },
      states: {
        SelectFoods: {},
        ImportingCatalog: {},
        Failed: { fields: { message: Schema.NonEmptyString } },
        Success: { fields: { message: Schema.NonEmptyString } },
      },
    },
  },
});

export const CatalogImportEvents = Machine.events({
  ImportSelectedCatalogFoods: {},
  OpenPreviewCatalogImportFile: {},
  ToggleCatalogFood: { foodId: Domain.FoodId },
});

export const CatalogImportMachine = Machine.make({
  id: "CatalogImport",
  root: CatalogImportStates,
  events: CatalogImportEvents,
  timers: { importCatalogSuccess: "3 seconds" },
  effects: {
    previewCatalogImportFile: Effect.gen(function* () {
      const fileTransfers = yield* BackupFileTransfer.BackupFileTransfer;
      const pickedFile = yield* fileTransfers.pickFile({
        mimeTypes: BackupImportMimeTypes,
      });

      return yield* Match.value(pickedFile).pipe(
        Match.tagsExhaustive({
          BackupFilePickCanceled: () =>
            Effect.succeed({ _tag: "Canceled" as const }),
          PickedBackupFile: Effect.fnUntraced(function* (pickedFile) {
            const json = yield* _decodeMobileJsonFile({
              bytes: pickedFile.bytes,
              fileName: pickedFile.fileName,
            });
            const transfers = yield* FoodCatalogTransfer.FoodCatalogTransfers;
            const decodedCatalog = yield* FoodCatalogShare.decodeShareText({
              text: json,
            });
            const preview = yield* transfers.previewImportFromJson({
              input: { json: decodedCatalog.catalogJson },
            });
            const selectedFoodIds = preview.candidates
              .filter(
                (candidate) =>
                  candidate.selection.selectable &&
                  candidate.selection.defaultSelected &&
                  candidate.status !== "already-present" &&
                  candidate.nameStatus !== "same-name-local"
              )
              .map((candidate) => candidate.food.id);

            return {
              _tag: "Previewed" as const,
              catalogJson: decodedCatalog.catalogJson,
              candidates: preview.candidates,
              message: `Previewed ${pickedFile.fileName}. Previewed ${preview.candidates.length} foods. ${selectedFoodIds.length} selected by default.`,
              selectedFoodIds,
            };
          }),
        })
      );
    }),
    importSelectedCatalogFoods: ({
      catalogJson,
      selectedFoodIds,
    }: {
      readonly catalogJson: string;
      readonly selectedFoodIds: readonly Domain.FoodId[];
    }) =>
      Effect.gen(function* () {
        const transfers = yield* FoodCatalogTransfer.FoodCatalogTransfers;
        const importedCatalog = yield* transfers.importSelectedFromJson({
          input: { json: catalogJson, selectedFoodIds },
        });

        return {
          message: `Imported ${importedCatalog.importedFoods.length} foods.`,
        };
      }),
  },
}).handle({
  initial: { target: "Idle" },
  states: {
    Idle: {
      on: { OpenPreviewCatalogImportFile: { target: "ImportingPreview" } },
    },
    ImportingPreview: {
      invoke: {
        src: "previewCatalogImportFile",
        onDone: {
          branches: [{ target: "Idle" }, { target: "CatalogPreview" }],
          resolve: ({ output, select }) =>
            Match.value(output).pipe(
              Match.tagsExhaustive({
                Canceled: () => select.target("Idle"),
                Previewed: ({ candidates, catalogJson, selectedFoodIds }) =>
                  select.target("CatalogPreview", {
                    data: {
                      catalogJson,
                      previewCandidates: candidates,
                      selectedFoodIds: HashSet.fromIterable(selectedFoodIds),
                    },
                  }),
              })
            ),
        },
        onFailure: {
          target: "PreviewFailed",
          data: ({ error }) => ({ message: _backupErrorMessage({ error }) }),
        },
      },
    },
    PreviewFailed: {
      on: { OpenPreviewCatalogImportFile: { target: "ImportingPreview" } },
    },
    CatalogPreview: {
      initial: { target: "CatalogPreview.SelectFoods" },
      on: {
        ToggleCatalogFood: {
          update: {
            CatalogPreview: ({ state, event }) => ({
              ...state,
              selectedFoodIds: Option.match(
                Array.findFirst(
                  state.previewCandidates,
                  (candidate) =>
                    candidate.food.id === event.foodId &&
                    candidate.selection.selectable
                ),
                {
                  onNone: () => state.selectedFoodIds,
                  onSome: () =>
                    HashSet.has(state.selectedFoodIds, event.foodId)
                      ? HashSet.remove(state.selectedFoodIds, event.foodId)
                      : HashSet.add(state.selectedFoodIds, event.foodId),
                }
              ),
            }),
          },
        },
      },
      states: {
        SelectFoods: {
          on: {
            ImportSelectedCatalogFoods: {
              target: "CatalogPreview.ImportingCatalog",
            },
          },
        },
        ImportingCatalog: {
          invoke: {
            src: "importSelectedCatalogFoods",
            input: ({ ancestors }) => ({
              catalogJson: ancestors.CatalogPreview.catalogJson,
              selectedFoodIds: Array.fromIterable(
                ancestors.CatalogPreview.selectedFoodIds
              ),
            }),
            onDone: {
              target: "CatalogPreview.Success",
              data: ({ output }) => ({ message: output.message }),
            },
            onFailure: {
              target: "CatalogPreview.Failed",
              data: ({ error }) => ({
                message: _backupErrorMessage({ error }),
              }),
            },
          },
        },
        Failed: {
          on: {
            ImportSelectedCatalogFoods: {
              target: "CatalogPreview.ImportingCatalog",
            },
          },
        },
        Success: {
          invoke: { src: "importCatalogSuccess", onDone: { target: "Idle" } },
        },
      },
    },
  },
});
