import { SqliteClient } from "@effect/sql-sqlite-node";
import { EventTrackingTimeZone } from "@mai/event-tracking/services/time-zone";
import { SqliteStoresLayer } from "@mai/sqlite/layers/sqlite-data";
import { DateTime, Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { RpcClient, RpcSerialization, RpcServer } from "effect/rpc";

import { Caller, CurrentCaller, CredentialId } from "../src/caller.ts";
import { RemoteServicesLayer } from "../src/client/index.ts";
import { RpcAuthentication } from "../src/rpc/authentication.ts";
import { MaiRpcs } from "../src/rpc/index.ts";
import { RpcWriteSeam } from "../src/rpc/write-seam.ts";
import {
  DomainHandlersLayer,
  DomainServicesLayer,
} from "../src/server/index.ts";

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

const ServerLayer = RpcServer.layerHttp({
  group: MaiRpcs,
  path: "/rpc",
  protocol: "http",
}).pipe(
  Layer.provide(DomainHandlersLayer),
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
