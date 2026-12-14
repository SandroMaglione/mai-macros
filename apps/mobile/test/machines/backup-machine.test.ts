import { describe, expect, it } from "@effect/vitest";
import { AppDataStore, Backup } from "@mai/nutrition";
import { BackupFileTransfer, Gzip } from "@mai/services";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Option } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";

import {
  BackupExportEvents,
  BackupExportMachine,
  BackupExportStates,
  BackupImportEvents,
  BackupImportMachine,
  BackupImportStates,
} from "@/machines/backup-machine";
import { ServerData, ServerDataFailure } from "@/machines/services/server-data";

type FakeDevice = {
  readonly picks: Effect.Effect<
    BackupFileTransfer.BackupFilePickResult,
    BackupFileTransfer.BackupFileTransferError
  >[];
  readonly replacedStores: AppDataStore.AppDataStores[];
  readonly serverReplacements: string[];
  readonly serverFailures: ServerDataFailure[];
  readonly shared: BackupFileTransfer.ShareBackupFileInput[];
};

const _makeDevice = (): FakeDevice => ({
  picks: [],
  replacedStores: [],
  serverReplacements: [],
  serverFailures: [],
  shared: [],
});

const _emptyStores: AppDataStore.AppDataStores = {
  activeMealPlanSelections: [],
  bodyWeightEntries: [],
  dailyLogs: [],
  foods: [],
  mealEntries: [],
  plans: [],
  recordableEvents: [],
  recordedEvents: [],
};

const _serverCounts = {
  foods: 40,
  mealEntries: 900,
  bodyWeightEntries: 120,
  dailyLogs: 300,
  plans: 2,
  recordedEvents: 15,
};

const _backupServices = Backup.Backups.layer;

const _servicesLayer = ({
  device,
  readStores = Effect.succeed(_emptyStores),
}: {
  readonly device: FakeDevice;
  readonly readStores?: Effect.Effect<
    AppDataStore.AppDataStores,
    AppDataStore.AppDataStoreError
  >;
}) =>
  Layer.provideMerge(
    _backupServices,
    Layer.mergeAll(
      Layer.mock(AppDataStore.AppDataStore, {
        readStores,
        replaceStores: (stores) =>
          Effect.sync(() => device.replacedStores.push(stores)),
      }),
      Layer.mock(BackupFileTransfer.BackupFileTransfer, {
        pickFile: () =>
          Effect.suspend(
            () =>
              device.picks.shift() ??
              Effect.succeed(new BackupFileTransfer.BackupFilePickCanceled())
          ),
        shareFile: (file) =>
          Effect.sync(() => {
            device.shared.push(file);

            return new BackupFileTransfer.SharedBackupFile({
              fileName: file.fileName,
            });
          }),
      }),
      Layer.succeed(ServerData, {
        counts: Effect.succeed(_serverCounts),
        replaceAll: (json) =>
          Effect.suspend(() => {
            const failure = device.serverFailures.shift();
            if (failure !== undefined) {
              return Effect.fail(failure);
            }
            device.serverReplacements.push(json);
            return Effect.void;
          }),
      }),
      Layer.succeed(
        SecureRandom.SecureRandom,
        SecureRandom.make((size) =>
          crypto.getRandomValues(new Uint8Array(size))
        )
      ),
      Digest.layerWebCrypto,
      Gzip.Gzip.Default
    )
  );

describe("BackupExportMachine", () => {
  it.effect("keeps the backup name across states", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(BackupExportMachine, {
        events: [
          BackupExportEvents.ChangeBackupName({ backupName: "Weekly" }),
          BackupExportEvents.ExportBackup(),
          BackupExportEvents.ChangeBackupName({ backupName: "Weekly 2" }),
        ],
      });

      yield* MachineTest.verify(BackupExportMachine, trace);
      expect(trace.steps.map(({ after }) => after.state.path)).toEqual([
        "Idle",
        "Exporting",
        "Exporting",
      ]);
      expect(trace.final.value.backupName).toBe("Weekly 2");

      expect(
        MachineTest.coverage(
          BackupExportMachine,
          trace
        ).transitions.definitions.misses.map(
          ({ source, trigger }) => `${source}:${trigger.type}`
        )
      ).toEqual([
        "Exporting:invoke",
        "Exporting:invoke",
        "Failed:event",
        "Success:invoke",
      ]);
    })
  );

  it.effect(
    "shares a gzip backup named after the input and hides the notice after 3 seconds",
    () => {
      const device = _makeDevice();

      return Effect.gen(function* () {
        const machine = yield* LocalMachine.start(BackupExportMachine);

        yield* machine.send(
          BackupExportEvents.ChangeBackupName({ backupName: " My Backup! " })
        );
        yield* machine.send(BackupExportEvents.ExportBackup());
        const success = yield* Machine.waitFor(machine, ({ state }) =>
          BackupExportStates.matches(state, "Success")
        );
        const [shared] = device.shared;

        expect(shared?.fileName).toMatch(
          /^my-backup-format-v1-db-v\d+-1970-01-01\.json\.gz$/
        );
        expect(shared?.mimeType).toBe("application/gzip");
        expect(
          Option.map(
            BackupExportStates.get(success.state, "Success"),
            ({ message }) => message
          )
        ).toEqual(
          Option.some(
            `Downloaded the server's data. Opened share options for ${shared?.fileName ?? ""}.`
          )
        );

        yield* TestClock.adjust("2999 millis");
        expect(
          BackupExportStates.matches(yield* machine.state, "Success")
        ).toBe(true);
        yield* TestClock.adjust("1 millis");
        yield* Machine.waitFor(machine, ({ state }) =>
          BackupExportStates.matches(state, "Idle")
        );
      }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
    }
  );

  it.effect("falls back to a generic message for errors without detail", () => {
    const device = _makeDevice();

    return Effect.gen(function* () {
      const machine = yield* LocalMachine.start(BackupExportMachine);

      yield* machine.send(BackupExportEvents.ExportBackup());
      const failed = yield* Machine.waitFor(machine, ({ state }) =>
        BackupExportStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          BackupExportStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(Option.some("The backup action could not finish."));

      yield* machine.send(BackupExportEvents.ExportBackup());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupExportStates.matches(state, "Failed")
      );
    }).pipe(
      Effect.provide(
        _servicesLayer({
          device,
          readStores: Effect.fail(
            new AppDataStore.AppDataStoreError({ cause: "locked" })
          ),
        })
      ),
      Effect.scoped
    );
  });
});

const _pickExportedBackup = (device: FakeDevice) =>
  Effect.gen(function* () {
    const backups = yield* Backup.Backups;
    const gzip = yield* Gzip.Gzip;
    const exported = yield* backups.exportToJson();
    const bytes = yield* gzip.gzipText({ text: exported.json });

    device.picks.push(
      Effect.succeed(
        new BackupFileTransfer.PickedBackupFile({
          bytes,
          fileName: "weekly.json.gz",
          uri: "file:///weekly.json.gz",
        })
      )
    );

    return exported.json;
  });

describe("BackupImportMachine", () => {
  it.effect("asks before replacing and can be canceled", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(BackupImportMachine, {
        events: [
          BackupImportEvents.ImportFile(),
          BackupImportEvents.Cancel(),
          BackupImportEvents.Confirm(),
        ],
      });

      yield* MachineTest.verify(BackupImportMachine, trace);
      expect(trace.finalConfiguration).toContain("PickingFile");
    })
  );

  it.effect(
    "shows the file and server counts, then replaces the server's data only after confirmation",
    () => {
      const device = _makeDevice();

      return Effect.gen(function* () {
        const json = yield* _pickExportedBackup(device);
        const machine = yield* LocalMachine.start(BackupImportMachine);

        yield* machine.send(BackupImportEvents.ImportFile());
        const confirming = yield* Machine.waitFor(machine, ({ state }) =>
          BackupImportStates.matches(state, "Selected.Confirming")
        );

        expect(
          Option.map(
            BackupImportStates.get(confirming.state, "Selected"),
            ({ fileName, fileCounts }) => ({
              fileName,
              foods: fileCounts.foods,
            })
          )
        ).toEqual(Option.some({ fileName: "weekly.json.gz", foods: 0 }));
        expect(
          Option.map(
            BackupImportStates.get(confirming.state, "Selected.Confirming"),
            ({ serverCounts }) => serverCounts
          )
        ).toEqual(Option.some(_serverCounts));
        expect(device.serverReplacements).toEqual([]);

        yield* machine.send(BackupImportEvents.Confirm());
        const success = yield* Machine.waitFor(machine, ({ state }) =>
          BackupImportStates.matches(state, "Success")
        );

        expect(
          Option.map(
            BackupImportStates.get(success.state, "Success"),
            ({ message }) => message
          )
        ).toEqual(
          Option.some("Replaced the server's data with weekly.json.gz.")
        );
        expect(device.serverReplacements).toEqual([json]);
        expect(device.replacedStores).toEqual([]);

        yield* TestClock.adjust("4 seconds");
        yield* Machine.waitFor(machine, ({ state }) =>
          BackupImportStates.matches(state, "Idle")
        );
      }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
    }
  );

  it.effect("cancels a selected file without touching the server", () => {
    const device = _makeDevice();

    return Effect.gen(function* () {
      yield* _pickExportedBackup(device);
      const machine = yield* LocalMachine.start(BackupImportMachine);

      yield* machine.send(BackupImportEvents.ImportFile());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Selected.Confirming")
      );
      yield* machine.send(BackupImportEvents.Cancel());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Idle")
      );

      expect(device.serverReplacements).toEqual([]);
    }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
  });

  it.effect("keeps the selected file when the upload fails", () => {
    const device = _makeDevice();
    device.serverFailures.push(
      new ServerDataFailure({
        message:
          "No connection. Mai cannot reach the server. Check your connection and try again.",
      })
    );

    return Effect.gen(function* () {
      const json = yield* _pickExportedBackup(device);
      const machine = yield* LocalMachine.start(BackupImportMachine);

      yield* machine.send(BackupImportEvents.ImportFile());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Selected.Confirming")
      );
      yield* machine.send(BackupImportEvents.Confirm());
      const retry = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          BackupImportStates.matches(state, "Selected.Confirming") &&
          Option.exists(
            BackupImportStates.get(state, "Selected.Confirming"),
            ({ message }) => message !== null
          )
      );

      expect(
        Option.map(
          BackupImportStates.get(retry.state, "Selected.Confirming"),
          ({ message }) => message
        )
      ).toEqual(
        Option.some(
          "No connection. Mai cannot reach the server. Check your connection and try again."
        )
      );

      yield* machine.send(BackupImportEvents.Confirm());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Success")
      );
      expect(device.serverReplacements).toEqual([json]);
    }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
  });

  it.effect("returns to idle when the pick is canceled", () => {
    const device = _makeDevice();

    return Effect.gen(function* () {
      const machine = yield* LocalMachine.start(BackupImportMachine);

      yield* machine.send(BackupImportEvents.ImportFile());
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "PickingFile")
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Idle")
      );
      expect(device.serverReplacements).toEqual([]);
    }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
  });

  it.effect("rejects a file that is not a Mai backup", () => {
    const device = _makeDevice();

    return Effect.gen(function* () {
      const gzip = yield* Gzip.Gzip;
      const bytes = yield* gzip.gzipText({ text: '{"hello":"world"}' });
      device.picks.push(
        Effect.succeed(
          new BackupFileTransfer.PickedBackupFile({
            bytes,
            fileName: "notes.json.gz",
            uri: "file:///notes.json.gz",
          })
        )
      );
      const machine = yield* LocalMachine.start(BackupImportMachine);

      yield* machine.send(BackupImportEvents.ImportFile());
      const failed = yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          BackupImportStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(
        Option.some(
          "This file is not a Mai backup. Choose a file exported from Mai."
        )
      );
    }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
  });

  it.effect("shows the file transfer failure detail", () => {
    const device = _makeDevice();

    device.picks.push(
      Effect.fail(
        new BackupFileTransfer.BackupFileTransferError({
          detail: "Could not open the file picker.",
          reason: "file-pick-failed",
        })
      )
    );

    return Effect.gen(function* () {
      const machine = yield* LocalMachine.start(BackupImportMachine);

      yield* machine.send(BackupImportEvents.ImportFile());
      const failed = yield* Machine.waitFor(machine, ({ state }) =>
        BackupImportStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          BackupImportStates.get(failed.state, "Failed"),
          ({ message }) => message
        )
      ).toEqual(Option.some("Could not open the file picker."));
    }).pipe(Effect.provide(_servicesLayer({ device })), Effect.scoped);
  });
});
