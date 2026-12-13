import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { Effect } from "effect";

import { BodyWeightsRpcs } from "../rpc/body-weights.ts";

export const BodyWeightsHandlers = BodyWeightsRpcs.toLayer(
  Effect.gen(function* () {
    const bodyWeights = yield* BodyWeights;
    return BodyWeightsRpcs.of({
      "BodyWeights.findByDate": (input) => bodyWeights.findByDate({ input }),
      "BodyWeights.list": () => bodyWeights.list(),
      "BodyWeights.listRange": (input) => bodyWeights.listRange({ input }),
      "BodyWeights.save": (input) => bodyWeights.save({ input }),
      "BodyWeights.importBatch": (input) => bodyWeights.importBatch({ input }),
      "BodyWeights.delete": (input) => bodyWeights.delete({ input }),
    });
  })
);
