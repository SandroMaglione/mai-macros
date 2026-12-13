import { describe, expect, it } from "@effect/vitest";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Option } from "effect";

import {
  DeviceDataUploadEvents,
  DeviceDataUploadMachine,
  DeviceDataUploadStates,
} from "@/machines/device-data-upload-machine";
import { OnDeviceDatabase } from "@/machines/services/device-data";
import type { DataCounts } from "@/machines/services/device-data";
import { ServerData, ServerDataFailure } from "@/machines/services/server-data";

const _phone: DataCounts = {
  foods: 12,
  mealEntries: 340,
  bodyWeightEntries: 25,
  dailyLogs: 90,
  plans: 1,
  recordedEvents: 4,
};

const _server: DataCounts = {
  foods: 3,
  mealEntries: 7,
  bodyWeightEntries: 1,
  dailyLogs: 2,
  plans: 1,
  recordedEvents: 0,
};

interface UploadLog {
  readonly uploads: string[];
  readonly failures: ServerDataFailure[];
  exports: number;
}

const _layer = ({
  log,
  deviceCounts,
}: {
  readonly log: UploadLog;
  readonly deviceCounts: DataCounts | null;
}) =>
  Layer.mergeAll(
    Layer.succeed(OnDeviceDatabase, {
      counts: Effect.succeed(deviceCounts),
      exportBackupJson: Effect.sync(() => {
        log.exports += 1;
        return '{"backup":"phone"}';
      }),
    }),
    Layer.succeed(ServerData, {
      counts: Effect.succeed(_server),
      replaceAll: (json) =>
        Effect.suspend(() => {
          const failure = log.failures.shift();
          if (failure !== undefined) {
            return Effect.fail(failure);
          }
          log.uploads.push(json);
          return Effect.void;
        }),
    })
  );

const _log = (): UploadLog => ({ uploads: [], failures: [], exports: 0 });

describe("DeviceDataUploadMachine", () => {
  it.effect("explores the upload protocol", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(DeviceDataUploadMachine, {
        input: { autoConfirm: false },
        events: [
          DeviceDataUploadEvents.Confirm(),
          DeviceDataUploadEvents.Retry(),
        ],
      });

      yield* MachineTest.verify(DeviceDataUploadMachine, trace);
    })
  );

  it.live(
    "shows what will be replaced and uploads only after confirmation",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const upload = yield* LocalMachine.start(DeviceDataUploadMachine, {
          autoConfirm: false,
        });
        const confirming = yield* Machine.waitFor(upload, ({ state }) =>
          DeviceDataUploadStates.matches(state, "Ready.Confirming")
        );

        expect(
          Option.map(
            DeviceDataUploadStates.get(confirming.state, "Ready"),
            (state) => state.deviceCounts
          )
        ).toEqual(Option.some(_phone));
        expect(
          Option.map(
            DeviceDataUploadStates.get(confirming.state, "Ready.Confirming"),
            (state) => state.serverCounts
          )
        ).toEqual(Option.some(_server));
        expect(log.exports).toBe(0);
        expect(log.uploads).toEqual([]);

        yield* upload.send(DeviceDataUploadEvents.Confirm());
        yield* Machine.waitFor(upload, ({ state }) =>
          DeviceDataUploadStates.matches(state, "Ready.Uploaded")
        );

        expect(log.uploads).toEqual(['{"backup":"phone"}']);
      }).pipe(
        Effect.provide(_layer({ log, deviceCounts: _phone })),
        Effect.scoped
      );
    }
  );

  it.live(
    "keeps the confirmation open with the reason when the upload fails",
    () => {
      const log = _log();
      log.failures.push(
        new ServerDataFailure({
          message: "The server could not take the data.",
        })
      );
      return Effect.gen(function* () {
        const upload = yield* LocalMachine.start(DeviceDataUploadMachine, {
          autoConfirm: false,
        });
        yield* Machine.waitFor(upload, ({ state }) =>
          DeviceDataUploadStates.matches(state, "Ready.Confirming")
        );
        yield* upload.send(DeviceDataUploadEvents.Confirm());
        const failed = yield* Machine.waitFor(upload, ({ state }) =>
          Option.exists(
            DeviceDataUploadStates.get(state, "Ready.Confirming"),
            (confirming) => confirming.message !== null
          )
        );

        expect(
          Option.map(
            DeviceDataUploadStates.get(failed.state, "Ready.Confirming"),
            (state) => state.message
          )
        ).toEqual(Option.some("The server could not take the data."));

        yield* upload.send(DeviceDataUploadEvents.Confirm());
        yield* Machine.waitFor(upload, ({ state }) =>
          DeviceDataUploadStates.matches(state, "Ready.Uploaded")
        );
        expect(log.uploads).toHaveLength(1);
      }).pipe(
        Effect.provide(_layer({ log, deviceCounts: _phone })),
        Effect.scoped
      );
    }
  );

  it.live("says when the phone has nothing to upload", () => {
    const log = _log();
    return Effect.gen(function* () {
      const upload = yield* LocalMachine.start(DeviceDataUploadMachine, {
        autoConfirm: false,
      });
      yield* Machine.waitFor(upload, ({ state }) =>
        DeviceDataUploadStates.matches(state, "NoDeviceData")
      );
      expect(log.uploads).toEqual([]);
    }).pipe(Effect.provide(_layer({ log, deviceCounts: null })), Effect.scoped);
  });

  it.live("confirms by itself only when started with autoConfirm", () => {
    const log = _log();
    return Effect.gen(function* () {
      const upload = yield* LocalMachine.start(DeviceDataUploadMachine, {
        autoConfirm: true,
      });
      yield* Machine.waitFor(upload, ({ state }) =>
        DeviceDataUploadStates.matches(state, "Ready.Uploaded")
      );
      expect(log.uploads).toHaveLength(1);
    }).pipe(
      Effect.provide(_layer({ log, deviceCounts: _phone })),
      Effect.scoped
    );
  });
});
