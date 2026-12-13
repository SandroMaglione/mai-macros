import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { Backups } from "@mai/nutrition/services/backup";
import { BodyWeightReports } from "@mai/nutrition/services/body-weight-reports";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { FoodCatalogTransfers } from "@mai/nutrition/services/food-catalog-transfer";
import { Foods } from "@mai/nutrition/services/foods";
import { MealEntries } from "@mai/nutrition/services/meal-entries";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { NutritionReports } from "@mai/nutrition/services/nutrition-reports";
import { NutritionViews } from "@mai/nutrition/services/nutrition-views";
import { Layer } from "effect";

import { BackupsHandlers } from "./backups.ts";
import { BodyWeightReportsHandlers } from "./body-weight-reports.ts";
import { BodyWeightsHandlers } from "./body-weights.ts";
import { DailyLogsHandlers } from "./daily-logs.ts";
import { FoodCatalogTransfersHandlers } from "./food-catalog-transfers.ts";
import { FoodsHandlers } from "./foods.ts";
import { MealEntriesHandlers } from "./meal-entries.ts";
import { MealPlansHandlers } from "./meal-plans.ts";
import { NutritionReportsHandlers } from "./nutrition-reports.ts";
import { NutritionViewsHandlers } from "./nutrition-views.ts";
import { RecordableEventsHandlers } from "./recordable-events.ts";
import { RecordedEventsHandlers } from "./recorded-events.ts";

const CoreDomainServicesLayer = Layer.mergeAll(
  Foods.layer,
  MealEntries.layer,
  MealPlans.layer,
  DailyLogs.layer,
  BodyWeights.layer,
  BodyWeightReports.layer,
  NutritionReports.layer,
  Backups.layer,
  FoodCatalogTransfers.layer,
  RecordableEvents.layer,
  RecordedEvents.layer
);

export const DomainServicesLayer = NutritionViews.layer.pipe(
  Layer.provideMerge(CoreDomainServicesLayer)
);

export const DomainHandlersLayer = Layer.mergeAll(
  FoodsHandlers,
  MealEntriesHandlers,
  MealPlansHandlers,
  DailyLogsHandlers,
  BodyWeightsHandlers,
  BodyWeightReportsHandlers,
  NutritionReportsHandlers,
  NutritionViewsHandlers,
  BackupsHandlers,
  FoodCatalogTransfersHandlers,
  RecordableEventsHandlers,
  RecordedEventsHandlers
);
