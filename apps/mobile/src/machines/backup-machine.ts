import { describeRemoteFailure } from "@mai/api/client/failure";
import { Backup } from "@mai/nutrition";
import { BackupFileTransfer, Gzip } from "@mai/services";
import { Machine } from "@typeonce/effect-machine";
import { DateTime, Effect, Match, Option, Schema } from "effect";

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
            const gzip = yield* Gzip.Gzip;
            const json =
              pickedFile.fileName.toLowerCase().endsWith(".gz") ||
              Gzip.isGzipBytes({ bytes: pickedFile.bytes })
                ? yield* gzip.gunzipText({ bytes: pickedFile.bytes })
                : yield* gzip.bytesToText({ bytes: pickedFile.bytes });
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
