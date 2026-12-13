import { EventTrackingTimeZone } from "@mai/event-tracking/services/time-zone";
import { Backups } from "@mai/nutrition/services/backup";
import { ReactNativeSqliteLayer } from "@mai/sqlite/layers/react-native-sqlite";
import { Effect, Layer } from "effect";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import { legacyDeviceDatabaseLayer } from "./legacy-device-export.ts";
import { ReactNativeCryptoLayer } from "./react-native-crypto.ts";

const LegacyDatabaseFilename = "mai.db";

export const LegacyDeviceDatabaseLayer = legacyDeviceDatabaseLayer({
  databaseExists: Effect.sync(
    () =>
      (Platform.OS === "ios"
        ? new File(Paths.cache.parentDirectory, LegacyDatabaseFilename)
        : new File(
            Paths.document.parentDirectory,
            "databases",
            LegacyDatabaseFilename
          )
      ).exists
  ),
  backups: Backups.layer.pipe(
    Layer.provide(ReactNativeSqliteLayer({ filename: LegacyDatabaseFilename })),
    Layer.provide(
      Layer.mergeAll(ReactNativeCryptoLayer, EventTrackingTimeZone.layerLocal)
    )
  ),
});
