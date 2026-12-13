import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { Effect } from "effect";

import { BodyWeightReportsRpcs } from "../rpc/body-weight-reports.ts";

export const BodyWeightReportsHandlers = BodyWeightReportsRpcs.toLayer(
  Effect.gen(function* () {
    const bodyWeightReports = yield* BodyWeightReports;
    return BodyWeightReportsRpcs.of({
      "BodyWeightReports.getRange": (input) =>
        bodyWeightReports.getRange({ input }),
    });
  })
);
