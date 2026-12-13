import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema } from "effect";

import { DataCounts, OnDeviceDatabase } from "./services/device-data.ts";
import { ServerData } from "./services/server-data.ts";

export const DeviceDataUploadStates = Machine.state({
  fields: { autoConfirm: Schema.Boolean },
  states: {
    Checking: {},
    NoDeviceData: {},
    CheckFailed: { fields: { message: Schema.String } },
    Ready: {
      fields: { deviceCounts: DataCounts },
      states: {
        LoadingServerCounts: {},
        ServerCountsFailed: { fields: { message: Schema.String } },
        Confirming: {
          fields: {
            serverCounts: DataCounts,
            message: Schema.NullOr(Schema.String),
          },
        },
        Uploading: { fields: { serverCounts: DataCounts } },
        Uploaded: {},
      },
    },
  },
});

export const DeviceDataUploadEvents = Machine.events({
  Confirm: {},
  Retry: {},
});

export const DeviceDataUploadMachine = Machine.make({
  id: "DeviceDataUpload",
  root: DeviceDataUploadStates,
  events: DeviceDataUploadEvents,
  input: Schema.Struct({ autoConfirm: Schema.Boolean }),
  effects: {
    checkDevice: Effect.gen(function* () {
      const device = yield* OnDeviceDatabase;
      return yield* device.counts;
    }),
    loadServerCounts: Effect.gen(function* () {
      const server = yield* ServerData;
      return yield* server.counts;
    }),
    upload: Effect.gen(function* () {
      const device = yield* OnDeviceDatabase;
      const server = yield* ServerData;
      const json = yield* device.exportBackupJson;
      yield* server.replaceAll(json);
    }),
  },
}).handle({
  root: ({ input }) => ({ autoConfirm: input.autoConfirm }),
  initial: { target: "Checking" },
  states: {
    Checking: {
      invoke: {
        src: "checkDevice",
        onDone: {
          branches: [{ target: "NoDeviceData" }, { target: "Ready" }],
          resolve: ({ output, select }) =>
            output === null
              ? select.target("NoDeviceData")
              : select.target("Ready", { data: { deviceCounts: output } }),
        },
        onFailure: {
          target: "CheckFailed",
          data: ({ error }) => ({ message: error.message }),
        },
      },
    },
    NoDeviceData: {},
    CheckFailed: { on: { Retry: { target: "Checking" } } },
    Ready: {
      initial: { target: "Ready.LoadingServerCounts" },
      states: {
        LoadingServerCounts: {
          invoke: {
            src: "loadServerCounts",
            onDone: {
              branches: [
                { target: "Ready.Confirming" },
                { target: "Ready.Uploading" },
              ],
              resolve: ({ output, root, select }) =>
                root.autoConfirm
                  ? select.target("Ready.Uploading", {
                      data: { serverCounts: output },
                    })
                  : select.target("Ready.Confirming", {
                      data: { serverCounts: output, message: null },
                    }),
            },
            onFailure: {
              target: "Ready.ServerCountsFailed",
              data: ({ error }) => ({ message: error.message }),
            },
          },
        },
        ServerCountsFailed: {
          on: { Retry: { target: "Ready.LoadingServerCounts" } },
        },
        Confirming: {
          on: {
            Confirm: {
              target: "Ready.Uploading",
              data: ({ state }) => ({ serverCounts: state.serverCounts }),
            },
          },
        },
        Uploading: {
          invoke: {
            src: "upload",
            onDone: { target: "Ready.Uploaded" },
            onFailure: {
              target: "Ready.Confirming",
              data: ({ state, error }) => ({
                serverCounts: state.serverCounts,
                message: remoteFailureMessage({
                  error,
                  fallback: error.message,
                }),
              }),
            },
          },
        },
        Uploaded: {},
      },
    },
  },
});
