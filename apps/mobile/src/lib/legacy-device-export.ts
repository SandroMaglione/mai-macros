import { Backups } from "@mai/nutrition/services/backup";
import { Effect, Layer } from "effect";

import {
  DeviceDataUnavailable,
  OnDeviceDatabase,
} from "@/machines/services/device-data";

export const legacyDeviceDatabaseLayer = <E>({
  databaseExists,
  backups,
}: {
  readonly databaseExists: Effect.Effect<boolean>;
  readonly backups: Layer.Layer<Backups, E>;
}) => {
  const legacyExport = Effect.gen(function* () {
    if (!(yield* databaseExists)) {
      return null;
    }
    return yield* Effect.gen(function* () {
      const service = yield* Backups;
      return yield* service.exportToJson();
    }).pipe(Effect.provide(backups));
  }).pipe(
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

  return Layer.succeed(OnDeviceDatabase, {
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
};
