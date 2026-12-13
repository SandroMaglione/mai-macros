import { SqliteClient } from "@effect/sql-sqlite-node";
import { EventTrackingTimeZone } from "@mai/event-tracking/services/time-zone";
import { SqliteStoresLayer } from "@mai/sqlite/layers/sqlite-data";
import { Context, DateTime, Effect, Layer, Ref } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc";

import { Caller, CurrentCaller, CredentialId } from "../src/caller.ts";
import { RemoteServicesLayer } from "../src/client/index.ts";
import {
  CachedProtocolEvents,
  ReadCache,
  cachedProtocolLayer,
} from "../src/client/read-cache.ts";
import { RpcAuthentication } from "../src/rpc/authentication.ts";
import { MaiRpcs } from "../src/rpc/index.ts";
import { RpcWriteSeam } from "../src/rpc/write-seam.ts";
import {
  DomainHandlersLayer,
  DomainServicesLayer,
} from "../src/server/index.ts";
import { ServerFeatureHandlersLayer } from "../src/server/server-features.ts";
import { ActivityLog } from "../src/services/activity-log.ts";
import { PushDevices } from "../src/services/push-devices.ts";
import { Reminders } from "../src/services/reminders.ts";

const owner = new Caller({
  id: CredentialId.make("testowner"),
  kind: "session",
  name: "test owner",
  scope: "admin",
});

const UtcTimeZoneLayer = Layer.succeed(EventTrackingTimeZone, {
  current: Effect.succeed(DateTime.zoneMakeOffset(0)),
});

const DomainLayer = DomainServicesLayer.pipe(
  Layer.provideMerge(SqliteStoresLayer),
  Layer.provide(SqliteClient.layer({ filename: ":memory:", disableWAL: true })),
  Layer.provide(SecureRandom.layerWebCrypto),
  Layer.provide(UtcTimeZoneLayer)
);

const _serverOnly = () => Effect.die("Only the Mai server provides this.");

const ServerFeaturesStub = Layer.mergeAll(
  Layer.succeed(ActivityLog, {
    list: _serverOnly,
    get: _serverOnly,
    undo: _serverOnly,
  }),
  Layer.succeed(PushDevices, {
    register: _serverOnly,
    unregister: _serverOnly,
    list: _serverOnly,
  }),
  Layer.succeed(Reminders, {
    getSettings: _serverOnly,
    setSettings: _serverOnly,
    snooze: _serverOnly,
    runAction: _serverOnly,
    status: _serverOnly,
  })
);

const ServerLayer = RpcServer.layerHttp({
  group: MaiRpcs,
  path: "/rpc",
  protocol: "http",
}).pipe(
  Layer.provide(DomainHandlersLayer),
  Layer.provide(
    ServerFeatureHandlersLayer.pipe(Layer.provide(ServerFeaturesStub))
  ),
  Layer.provide(
    Layer.mergeAll(
      Layer.succeed(RpcAuthentication, (effect) =>
        Effect.provideService(effect, CurrentCaller, owner)
      ),
      Layer.succeed(RpcWriteSeam, (effect) => effect)
    )
  ),
  Layer.provide(DomainLayer),
  Layer.provide(RpcSerialization.layerJson)
);

export const InProcessRemoteLayer = Layer.unwrap(
  Effect.gen(function* () {
    const { handler, dispose } = HttpRouter.toWebHandler(ServerLayer, {
      disableLogger: true,
    });
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    return RemoteServicesLayer.pipe(
      Layer.provide(
        RpcClient.layerProtocolHttp({ url: "http://mai.test/rpc" })
      ),
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.succeed(FetchHttpClient.Fetch, (input, init) =>
          handler(new Request(input, init))
        )
      )
    );
  })
);

export class FetchCount extends Context.Service<FetchCount, Ref.Ref<number>>()(
  "test/FetchCount"
) {}

export const InProcessCachedRemoteLayer = Layer.unwrap(
  Effect.gen(function* () {
    const { handler, dispose } = HttpRouter.toWebHandler(ServerLayer, {
      disableLogger: true,
    });
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    const count = yield* Ref.make(0);
    return RemoteServicesLayer.pipe(
      Layer.provide(
        cachedProtocolLayer(
          RpcClient.layerProtocolHttp({
            url: "http://mai.test/rpc",
            batch: { window: "5 millis" },
          })
        )
      ),
      Layer.provideMerge(ReadCache.layer),
      Layer.provide(
        Layer.succeed(CachedProtocolEvents, { unauthenticated: Effect.void })
      ),
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.succeed(FetchHttpClient.Fetch, (input, init) =>
          Ref.update(count, (value) => value + 1).pipe(
            Effect.andThen(
              Effect.promise(() => handler(new Request(input, init)))
            ),
            Effect.runPromise
          )
        )
      ),
      Layer.provideMerge(Layer.succeed(FetchCount, count))
    );
  })
);
