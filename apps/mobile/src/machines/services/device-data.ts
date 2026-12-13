import { Context, Schema } from "effect";
import type { Effect } from "effect";

export const DataCounts = Schema.Struct({
  foods: Schema.Int,
  mealEntries: Schema.Int,
  bodyWeightEntries: Schema.Int,
  dailyLogs: Schema.Int,
  plans: Schema.Int,
  recordedEvents: Schema.Int,
});

export type DataCounts = typeof DataCounts.Type;

export class DeviceDataUnavailable extends Schema.TaggedError<DeviceDataUnavailable>()(
  "DeviceDataUnavailable",
  { message: Schema.String }
) {}

export class OnDeviceDatabase extends Context.Service<
  OnDeviceDatabase,
  {
    readonly counts: Effect.Effect<DataCounts | null, DeviceDataUnavailable>;
    readonly exportBackupJson: Effect.Effect<string, DeviceDataUnavailable>;
  }
>()("OnDeviceDatabase") {}
