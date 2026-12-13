import {
  DailyLogs,
  DailyLogsInputSchemas,
} from "@mai/nutrition/services/daily-logs";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteDailyLogsLayer = Layer.effect(
  DailyLogs,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return DailyLogs.of({
      open: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.open,
            input,
            send: () => client["DailyLogs.open"](input),
          })
        ),
      create: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.create,
            input,
            send: () => client["DailyLogs.create"](input),
          })
        ),
      remove: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.remove,
            input,
            send: () => client["DailyLogs.remove"](input),
          })
        ),
      openOrCreate: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.openOrCreate,
            input,
            send: () => client["DailyLogs.openOrCreate"](input),
          })
        ),
      setMode: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.setMode,
            input,
            send: () => client["DailyLogs.setMode"](input),
          })
        ),
      setWaterServings: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.setWaterServings,
            input,
            send: () => client["DailyLogs.setWaterServings"](input),
          })
        ),
      changePlan: ({ input }) =>
        remote(
          sendValid({
            schema: DailyLogsInputSchemas.changePlan,
            input,
            send: () => client["DailyLogs.changePlan"](input),
          })
        ),
    });
  })
);
