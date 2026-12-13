import { BodyWeightEntry, DateKey } from "@mai/nutrition/domain";
import {
  BodyWeightReportsInputSchemas,
  InvalidBodyWeightReportRange,
} from "@mai/nutrition/services/body-weight-reports";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  NutritionStoreErrorWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";

const InvalidBodyWeightReportRangeWire = dataClass({
  schema: Schema.TaggedStruct("InvalidBodyWeightReportRange", {
    endDateKey: DateKey,
    startDateKey: DateKey,
  }),
  self: InvalidBodyWeightReportRange,
});

const BodyWeightReportPoint = Schema.Struct({
  dateKey: DateKey,
  weightKilograms: Schema.Number,
});

const BodyWeightReportInsight = Schema.Struct({
  id: Schema.String,
  parts: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      tone: Schema.Literals(["default", "highlight"]),
    })
  ),
  text: Schema.String,
  tone: Schema.Literals(["neutral", "positive", "warning"]),
});

const BodyWeightReportRange = Schema.Struct({
  cleanedEntries: Schema.mutable(Schema.Array(BodyWeightEntry)),
  endDateKey: DateKey,
  entries: Schema.mutable(Schema.Array(BodyWeightEntry)),
  insights: Schema.mutable(Schema.Array(BodyWeightReportInsight)),
  latestEntry: Schema.NullOr(BodyWeightEntry),
  outliers: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        entry: BodyWeightEntry,
        residualKilograms: Schema.Number,
      })
    )
  ),
  stableTrendPoints: Schema.mutable(Schema.Array(BodyWeightReportPoint)),
  startDateKey: DateKey,
  trendPoints: Schema.Array(BodyWeightReportPoint),
  weightedWeightKilograms: Schema.NullOr(Schema.Number),
});

export const BodyWeightReportsRpcs = RpcGroup.make(
  Rpc.make("BodyWeightReports.getRange", {
    payload: Schema.toEncoded(BodyWeightReportsInputSchemas.getRange),
    success: BodyWeightReportRange,
    error: Schema.Union([
      InvalidBodyWeightReportRangeWire,
      NutritionStoreErrorWire,
      SchemaErrorWire,
    ]),
  }).annotate(RequiredScope, "read")
);
