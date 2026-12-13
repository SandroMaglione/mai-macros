import { EventTrackingTimeZone } from "@mai/event-tracking/services/time-zone";
import { Backups } from "@mai/nutrition/services/backup";
import { ReactNativeSqliteLayer } from "@mai/sqlite/layers/react-native-sqlite";
import { Effect, Layer } from "effect";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import {
  DeviceDataUnavailable,
  OnDeviceDatabase,
} from "@/machines/services/device-data";

import { ReactNativeCryptoLayer } from "./react-native-crypto.ts";

const LegacyDatabaseFilename = "mai.db";

const LegacyBackupsLayer = Backups.layer.pipe(
  Layer.provide(ReactNativeSqliteLayer({ filename: LegacyDatabaseFilename })),
  Layer.provide(
    Layer.mergeAll(ReactNativeCryptoLayer, EventTrackingTimeZone.layerLocal)
  )
);

const legacyExport = Effect.gen(function* () {
  const exists = yield* Effect.sync(
    () =>
      (Platform.OS === "ios"
        ? new File(Paths.cache.parentDirectory, LegacyDatabaseFilename)
        : new File(
            Paths.document.parentDirectory,
            "databases",
            LegacyDatabaseFilename
          )
      ).exists
  );
  if (!exists) {
    return null;
  }
  const backups = yield* Backups;
  return yield* backups.exportToJson();
}).pipe(
  Effect.provide(LegacyBackupsLayer),
  Effect.tapError((error) =>
    Effect.logWarning("The on-device database could not be exported", error)
  ),
  Effect.mapError(
    () =>
      new DeviceDataUnavailable({
        message: "This phone's database could not be read.",
      })
  )
);

export const LegacyDeviceDatabaseLayer = Layer.succeed(OnDeviceDatabase, {
  counts: legacyExport.pipe(
    Effect.map((exported) =>
      exported === null
        ? null
        : {
            foods: exported.backup.integrity.counts.foods,
            mealEntries: exported.backup.integrity.counts.mealEntries,
            bodyWeightEntries:
              exported.backup.integrity.counts.bodyWeightEntries,
            dailyLogs: exported.backup.integrity.counts.dailyLogs,
            plans: exported.backup.integrity.counts.plans,
            recordedEvents: exported.backup.integrity.counts.recordedEvents,
          }
    )
  ),
  exportBackupJson: legacyExport.pipe(
    Effect.flatMap((exported) =>
      exported === null
        ? Effect.fail(
            new DeviceDataUnavailable({
              message: "This phone has no on-device database.",
            })
          )
        : Effect.succeed(exported.json)
    )
  ),
});
