import { RpcGroup } from "effect/rpc";

import { ActivityLogRpcs } from "./activity-log.ts";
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
import { NutritionViewsRpcs } from "./nutrition-views.ts";
import { PushDevicesRpcs } from "./push-devices.ts";
import { RecordableEventsRpcs } from "./recordable-events.ts";
import { RecordedEventsRpcs } from "./recorded-events.ts";
import { RemindersRpcs } from "./reminders.ts";
import { RpcWriteSeam } from "./write-seam.ts";

export {
  ActivityLogRpcs,
  BackupsRpcs,
  BodyWeightReportsRpcs,
  BodyWeightsRpcs,
  DailyLogsRpcs,
  FoodCatalogTransfersRpcs,
  FoodsRpcs,
  MealEntriesRpcs,
  MealPlansRpcs,
  NutritionReportsRpcs,
  NutritionViewsRpcs,
  PushDevicesRpcs,
  RecordableEventsRpcs,
  RecordedEventsRpcs,
  RemindersRpcs,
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
  NutritionViewsRpcs,
  BackupsRpcs,
  FoodCatalogTransfersRpcs,
  RecordableEventsRpcs,
  RecordedEventsRpcs
);

export const ServerRpcs = RpcGroup.make().merge(
  ActivityLogRpcs,
  PushDevicesRpcs,
  RemindersRpcs
);

export const MaiRpcs = DomainRpcs.merge(ServerRpcs)
  .middleware(RpcWriteSeam)
  .middleware(RpcAuthentication);
