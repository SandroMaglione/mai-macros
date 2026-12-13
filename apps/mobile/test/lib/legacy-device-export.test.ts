import { describe, expect, it } from "@effect/vitest";
import { Backups } from "@mai/nutrition/services/backup";
import { Effect, Layer } from "effect";

import { legacyDeviceDatabaseLayer } from "@/lib/legacy-device-export";
import { OnDeviceDatabase } from "@/machines/services/device-data";

describe("legacyDeviceDatabaseLayer", () => {
  it.effect(
    "does not open, and so create, the database when the phone has none",
    () => {
      const opened = { count: 0 };
      return Effect.gen(function* () {
        const device = yield* OnDeviceDatabase;
        const counts = yield* device.counts;
        const exported = yield* Effect.flip(device.exportBackupJson);

        expect(counts).toBeNull();
        expect(exported.message).toBe("This phone has no on-device database.");
        expect(opened.count).toBe(0);
      }).pipe(
        Effect.provide(
          legacyDeviceDatabaseLayer({
            databaseExists: Effect.succeed(false),
            backups: Layer.unwrap(
              Effect.sync(() => {
                opened.count += 1;
                return Layer.mock(Backups, {});
              })
            ),
          })
        )
      );
    }
  );
});
