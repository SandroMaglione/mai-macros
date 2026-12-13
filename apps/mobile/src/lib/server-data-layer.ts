import { ReadCache } from "@mai/api/client/read-cache";
import { MaiBackupCounts } from "@mai/nutrition/services/backup";
import * as Gzip from "@mai/services/services/gzip";
import { Effect, Layer, Schema } from "effect";
import type { HttpClient } from "effect/http";

import { ServerData, ServerDataFailure } from "@/machines/services/server-data";

import {
  httpFailureMessage,
  isUnauthenticatedFailure,
  signedInApiClient,
} from "./server-api.ts";
import { ServerConnection } from "./server-connection.ts";

const BackupCountsJson = Schema.fromJsonString(
  Schema.Struct({
    integrity: Schema.Struct({ counts: MaiBackupCounts }),
  })
);

export const ServerDataLayer = Layer.effect(
  ServerData,
  Effect.gen(function* () {
    const connection = yield* ServerConnection;
    const cache = yield* ReadCache;
    const gzip = yield* Gzip.Gzip;
    const platform = yield* Effect.context<HttpClient.HttpClient>();

    const call = <A, E, R extends HttpClient.HttpClient | ServerConnection>(
      effect: Effect.Effect<A, E, R>
    ) =>
      effect.pipe(
        Effect.tapError((error) =>
          isUnauthenticatedFailure(error) ? connection.expire : Effect.void
        ),
        Effect.mapError(
          (error) =>
            new ServerDataFailure({ message: httpFailureMessage(error) })
        ),
        Effect.provideContext(platform),
        Effect.provideService(ServerConnection, connection)
      );

    return ServerData.of({
      counts: call(
        Effect.gen(function* () {
          const client = yield* signedInApiClient;
          const bytes = yield* client.sync.snapshot();
          const json = yield* gzip.gunzipText({ bytes });
          const { integrity } =
            yield* Schema.decodeEffect(BackupCountsJson)(json);
          return {
            foods: integrity.counts.foods,
            mealEntries: integrity.counts.mealEntries,
            bodyWeightEntries: integrity.counts.bodyWeightEntries,
            dailyLogs: integrity.counts.dailyLogs,
            plans: integrity.counts.plans,
            recordedEvents: integrity.counts.recordedEvents,
          };
        })
      ),
      replaceAll: (backupJson) =>
        call(
          Effect.gen(function* () {
            const client = yield* signedInApiClient;
            const bytes = yield* gzip.gzipText({ text: backupJson });
            yield* client.sync.import({ payload: bytes });
            yield* cache.noteWrite;
          })
        ),
    });
  })
);
