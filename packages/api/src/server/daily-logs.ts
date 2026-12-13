import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Effect } from "effect";

import { DailyLogsRpcs } from "../rpc/daily-logs.ts";

export const DailyLogsHandlers = DailyLogsRpcs.toLayer(
  Effect.gen(function* () {
    const dailyLogs = yield* DailyLogs;
    return DailyLogsRpcs.of({
      "DailyLogs.open": (input) => dailyLogs.open({ input }),
      "DailyLogs.create": (input) => dailyLogs.create({ input }),
      "DailyLogs.remove": (input) => dailyLogs.remove({ input }),
      "DailyLogs.openOrCreate": (input) => dailyLogs.openOrCreate({ input }),
      "DailyLogs.setMode": (input) => dailyLogs.setMode({ input }),
      "DailyLogs.setWaterServings": (input) =>
        dailyLogs.setWaterServings({ input }),
      "DailyLogs.changePlan": (input) => dailyLogs.changePlan({ input }),
    });
  })
);
