import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new NutritionStoreError({ cause }));

export const RemoteDailyLogsLayer = Layer.effect(
  DailyLogs,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return DailyLogs.of({
      open: ({ input }) => remote(client["DailyLogs.open"](input)),
      create: ({ input }) => remote(client["DailyLogs.create"](input)),
      remove: ({ input }) => remote(client["DailyLogs.remove"](input)),
      openOrCreate: ({ input }) =>
        remote(client["DailyLogs.openOrCreate"](input)),
      setMode: ({ input }) => remote(client["DailyLogs.setMode"](input)),
      setWaterServings: ({ input }) =>
        remote(client["DailyLogs.setWaterServings"](input)),
      changePlan: ({ input }) => remote(client["DailyLogs.changePlan"](input)),
    });
  })
);
