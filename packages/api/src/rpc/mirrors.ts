import type { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import type { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import type { Backups } from "@mai/nutrition/services/backup";
import type { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import type { BodyWeights } from "@mai/nutrition/services/body-weights";
import type { DailyLogs } from "@mai/nutrition/services/daily-logs";
import type { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import type { Foods } from "@mai/nutrition/services/foods";
import type { MealEntries } from "@mai/nutrition/services/meal-entries";
import type { MealPlans } from "@mai/nutrition/services/meal-plans";
import type { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import type { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import type { RpcGroup } from "effect/rpc";

import type { ActivityLog } from "../services/activity-log.ts";
import type { PushDevices } from "../services/push-devices.ts";
import type { Reminders } from "../services/reminders.ts";
import type { ActivityLogRpcs } from "./activity-log.ts";
import type { BackupsRpcs } from "./backups.ts";
import type { BodyWeightReportsRpcs } from "./body-weight-reports.ts";
import type { BodyWeightsRpcs } from "./body-weights.ts";
import type { DailyLogsRpcs } from "./daily-logs.ts";
import type { FoodCatalogTransfersRpcs } from "./food-catalog-transfers.ts";
import type { FoodsRpcs } from "./foods.ts";
import type { MealEntriesRpcs } from "./meal-entries.ts";
import type { MealPlansRpcs } from "./meal-plans.ts";
import type { NutritionReportsRpcs } from "./nutrition-reports.ts";
import type { NutritionViewsRpcs } from "./nutrition-views.ts";
import type { PushDevicesRpcs } from "./push-devices.ts";
import type { RecordableEventsRpcs } from "./recordable-events.ts";
import type { RecordedEventsRpcs } from "./recorded-events.ts";
import type { RemindersRpcs } from "./reminders.ts";

type RpcTags<Group> = RpcGroup.Rpcs<Group>["_tag"];

type RpcOperations<Group, Prefix extends string> =
  RpcTags<Group> extends infer Tag
    ? Tag extends `${Prefix}.${infer Operation}`
      ? Operation
      : never
    : never;

type MirrorsService<Service, Group, Prefix extends string> = [
  Exclude<keyof Service, RpcOperations<Group, Prefix>>,
] extends [never]
  ? [Exclude<RpcOperations<Group, Prefix>, keyof Service>] extends [never]
    ? [Exclude<RpcTags<Group>, `${Prefix}.${string}`>] extends [never]
      ? true
      : {
          readonly rpcsOutsideTheService: Exclude<
            RpcTags<Group>,
            `${Prefix}.${string}`
          >;
        }
    : {
        readonly rpcsWithoutAnOperation: Exclude<
          RpcOperations<Group, Prefix>,
          keyof Service
        >;
      }
  : {
      readonly operationsWithoutAnRpc: Exclude<
        keyof Service,
        RpcOperations<Group, Prefix>
      >;
    };

type Mirrored<Result extends true> = Result;

export type MirroredServices = [
  Mirrored<MirrorsService<Foods["Service"], typeof FoodsRpcs, "Foods">>,
  Mirrored<
    MirrorsService<
      MealEntries["Service"],
      typeof MealEntriesRpcs,
      "MealEntries"
    >
  >,
  Mirrored<
    MirrorsService<MealPlans["Service"], typeof MealPlansRpcs, "MealPlans">
  >,
  Mirrored<
    MirrorsService<DailyLogs["Service"], typeof DailyLogsRpcs, "DailyLogs">
  >,
  Mirrored<
    MirrorsService<
      BodyWeights["Service"],
      typeof BodyWeightsRpcs,
      "BodyWeights"
    >
  >,
  Mirrored<
    MirrorsService<
      BodyWeightReports["Service"],
      typeof BodyWeightReportsRpcs,
      "BodyWeightReports"
    >
  >,
  Mirrored<
    MirrorsService<
      NutritionReports["Service"],
      typeof NutritionReportsRpcs,
      "NutritionReports"
    >
  >,
  Mirrored<
    MirrorsService<
      NutritionViews["Service"],
      typeof NutritionViewsRpcs,
      "NutritionViews"
    >
  >,
  Mirrored<MirrorsService<Backups["Service"], typeof BackupsRpcs, "Backups">>,
  Mirrored<
    MirrorsService<
      FoodCatalogTransfers["Service"],
      typeof FoodCatalogTransfersRpcs,
      "FoodCatalogTransfers"
    >
  >,
  Mirrored<
    MirrorsService<
      RecordableEvents["Service"],
      typeof RecordableEventsRpcs,
      "RecordableEvents"
    >
  >,
  Mirrored<
    MirrorsService<
      RecordedEvents["Service"],
      typeof RecordedEventsRpcs,
      "RecordedEvents"
    >
  >,
  Mirrored<
    MirrorsService<
      ActivityLog["Service"],
      typeof ActivityLogRpcs,
      "ActivityLog"
    >
  >,
  Mirrored<
    MirrorsService<
      PushDevices["Service"],
      typeof PushDevicesRpcs,
      "PushDevices"
    >
  >,
  Mirrored<
    MirrorsService<Reminders["Service"], typeof RemindersRpcs, "Reminders">
  >,
];
