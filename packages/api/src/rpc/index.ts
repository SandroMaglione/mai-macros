import { RpcGroup } from "effect/rpc";

import { RpcAuthentication } from "./authentication.ts";
import { BackupsRpcs } from "./backups.ts";
import { BodyWeightReportsRpcs } from "./body-weight-reports.ts";
import { BodyWeightsRpcs } from "./body-weights.ts";
import { DailyLogsRpcs } from "./daily-logs.ts";
import { FoodCatalogTransfersRpcs } from "./food-catalog-transfers.ts";
import { FoodsRpcs } from "./foods.ts";
import { MealEntriesRpcs } from "./meal-entries.ts";
import { MealPlansRpcs } from "./meal-plans.ts";
import { NutritionReportsRpcs } from "./nutrition-reports.ts";
import { RecordableEventsRpcs } from "./recordable-events.ts";
import { RecordedEventsRpcs } from "./recorded-events.ts";
import { RpcWriteSeam } from "./write-seam.ts";

export {
  BackupsRpcs,
  BodyWeightReportsRpcs,
  BodyWeightsRpcs,
  DailyLogsRpcs,
  FoodCatalogTransfersRpcs,
  FoodsRpcs,
  MealEntriesRpcs,
  MealPlansRpcs,
  NutritionReportsRpcs,
  RecordableEventsRpcs,
  RecordedEventsRpcs,
  RpcAuthentication,
  RpcWriteSeam,
};

export const DomainRpcs = RpcGroup.make().merge(
  FoodsRpcs,
  MealEntriesRpcs,
  MealPlansRpcs,
  DailyLogsRpcs,
  BodyWeightsRpcs,
  BodyWeightReportsRpcs,
  NutritionReportsRpcs,
  BackupsRpcs,
  FoodCatalogTransfersRpcs,
  RecordableEventsRpcs,
  RecordedEventsRpcs
);

export const MaiRpcs =
  DomainRpcs.middleware(RpcWriteSeam).middleware(RpcAuthentication);
