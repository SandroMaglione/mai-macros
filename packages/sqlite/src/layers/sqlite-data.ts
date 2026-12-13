import { Layer } from "effect";

import { runSqliteMigrations } from "../migrations/index.ts";
import { SqliteAppDataStoreLayer } from "./sqlite-app-data-store.ts";
import { SqliteEventTrackingStoreLayer } from "./sqlite-event-tracking-store.ts";
import { SqliteLocalDataLayer } from "./sqlite-local-data.ts";
import { SqliteNutritionStoreLayer } from "./sqlite-nutrition-store.ts";

export const SqliteMigrationsLayer = Layer.effectDiscard(runSqliteMigrations);

export const SqliteStoresLayer = SqliteAppDataStoreLayer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(SqliteNutritionStoreLayer, SqliteEventTrackingStoreLayer)
  ),
  Layer.provideMerge(SqliteMigrationsLayer)
);

export const SqliteDataLayer = Layer.mergeAll(
  SqliteStoresLayer,
  SqliteLocalDataLayer.pipe(Layer.provide(SqliteMigrationsLayer))
);
