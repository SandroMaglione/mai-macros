import { Layer } from "effect";

import { RemoteBackupsLayer } from "./backups.ts";
import { RemoteBodyWeightReportsLayer } from "./body-weight-reports.ts";
import { RemoteBodyWeightsLayer } from "./body-weights.ts";
import { RemoteDailyLogsLayer } from "./daily-logs.ts";
import { RemoteFoodCatalogTransfersLayer } from "./food-catalog-transfers.ts";
import { RemoteFoodsLayer } from "./foods.ts";
import { RemoteMealEntriesLayer } from "./meal-entries.ts";
import { RemoteMealPlansLayer } from "./meal-plans.ts";
import { RemoteNutritionReportsLayer } from "./nutrition-reports.ts";
import { RemoteRecordableEventsLayer } from "./recordable-events.ts";
import { RemoteRecordedEventsLayer } from "./recorded-events.ts";
import { MaiRpcClient } from "./rpc-client.ts";

export { MaiRpcClient };

export const RemoteServicesLayer = Layer.mergeAll(
  RemoteFoodsLayer,
  RemoteMealEntriesLayer,
  RemoteMealPlansLayer,
  RemoteDailyLogsLayer,
  RemoteBodyWeightsLayer,
  RemoteBodyWeightReportsLayer,
  RemoteNutritionReportsLayer,
  RemoteBackupsLayer,
  RemoteFoodCatalogTransfersLayer,
  RemoteRecordableEventsLayer,
  RemoteRecordedEventsLayer
).pipe(Layer.provide(MaiRpcClient.layer));
