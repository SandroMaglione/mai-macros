import * as BackupService from "./services/backup.ts";
import * as AppDataStoreService from "./services/app-data-store.ts";
import * as BodyWeightReportsService from "./services/body-weight-reports.ts";
import * as BodyWeightsService from "./services/body-weights.ts";
import * as DailyLogsService from "./services/daily-logs.ts";
import * as FoodCatalogTransferService from "./services/food-catalog-transfer.ts";
import * as FoodsService from "./services/foods.ts";
import * as LocalDataService from "./services/local-data.ts";
import * as MealEntriesService from "./services/meal-entries.ts";
import * as MealPlansService from "./services/meal-plans.ts";
import * as MigrationsService from "./migrations/index.ts";
import * as NutritionReportsService from "./services/nutrition-reports.ts";
import * as NutritionViewsService from "./services/nutrition-views.ts";
import * as StoreService from "./services/store.ts";

export * as DateKeyArithmetic from "./date-key-arithmetic.ts";
export * as DefaultFoods from "./default-foods.ts";
export * as Domain from "./domain.ts";
export * as FoodQuickInput from "./food-quick-input.ts";
export * as Metadata from "./metadata.ts";
export * as Measurements from "./measurements.ts";
export * as MealComparisons from "./meal-comparisons.ts";
export * as MealRepeats from "./meal-repeats.ts";
export * as Migrations from "./migrations/index.ts";
export * as PeriodSummary from "./period-summary.ts";
export * as Reminders from "./reminders.ts";
export * as Reporting from "./reporting.ts";
export * as TargetMargin from "./target-margin.ts";
export * as Utils from "./utils.ts";
export {
  AppDataStoreService as AppDataStore,
  BackupService as Backup,
  BodyWeightReportsService as BodyWeightReports,
  BodyWeightsService as BodyWeights,
  DailyLogsService as DailyLogs,
  FoodCatalogTransferService as FoodCatalogTransfer,
  FoodsService as Foods,
  LocalDataService as LocalData,
  MealEntriesService as MealEntries,
  MealPlansService as MealPlans,
  NutritionReportsService as NutritionReports,
  NutritionViewsService as NutritionViews,
  StoreService as Store,
};

export const Service = {
  AppDataStore: AppDataStoreService,
  Backup: BackupService,
  BodyWeightReports: BodyWeightReportsService,
  BodyWeights: BodyWeightsService,
  DailyLogs: DailyLogsService,
  FoodCatalogTransfer: FoodCatalogTransferService,
  Foods: FoodsService,
  LocalData: LocalDataService,
  MealEntries: MealEntriesService,
  MealPlans: MealPlansService,
  Migrations: MigrationsService,
  NutritionReports: NutritionReportsService,
  NutritionViews: NutritionViewsService,
  Store: StoreService,
} as const;

export type Service = typeof Service;
