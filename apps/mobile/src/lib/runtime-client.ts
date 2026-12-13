import { MaiRpcClient, RemoteServicesLayer } from "@mai/api/client/index";
import {
  CachedProtocolEvents,
  ReadCache,
  cachedProtocolLayer,
} from "@mai/api/client/read-cache";
import { RemoteActivityLogLayer } from "@mai/api/client/server-features";
import * as Gzip from "@mai/services/services/gzip";
import { Effect, Layer, ManagedRuntime, Option, Redacted } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";

import { AccountLayer } from "./account-layer.ts";
import { NavigationLayer } from "./navigation-layer.ts";
import { LegacyDeviceDatabaseLayer } from "./legacy-device-database.ts";
import {
  ConnectivityLayer,
  DataChangesLayer,
  LiveConnection,
} from "./live-connection-layer.ts";
import { ReactNativeCryptoLayer } from "./react-native-crypto.ts";
import { ServerConnection } from "./server-connection.ts";
import { ServerDataLayer } from "./server-data-layer.ts";
import { SessionLayer } from "./session-layer.ts";
import { SessionStore } from "./session-store.ts";

const RpcBatchWindow = "4 millis";

const RemoteClientLayer = Layer.mergeAll(
  RemoteServicesLayer,
  RemoteActivityLogLayer
).pipe(Layer.provide(MaiRpcClient.layer));

const RemoteDomainLayer = Layer.unwrap(
  Effect.gen(function* () {
    const connection = yield* ServerConnection;
    const protocol = RpcClient.layerProtocolHttp({
      url: "/rpc",
      batch: { window: RpcBatchWindow },
      transformClient: (client) =>
        HttpClient.mapRequestEffect(client, (request) =>
          connection.current.pipe(
            Effect.map((current) =>
              Option.match(current, {
                onNone: () => request,
                onSome: (credentials) =>
                  request.pipe(
                    HttpClientRequest.prependUrl(
                      credentials.serverUrl.replace(/\/+$/, "")
                    ),
                    HttpClientRequest.bearerToken(
                      Redacted.value(credentials.token)
                    )
                  ),
              })
            )
          )
        ),
    });
    return RemoteClientLayer.pipe(
      Layer.provide(cachedProtocolLayer(protocol)),
      Layer.provide(
        Layer.succeed(CachedProtocolEvents, {
          unauthenticated: connection.expire,
        })
      ),
      Layer.provide(RpcSerialization.layerJson)
    );
  })
);

const PlatformLayer = Layer.mergeAll(
  FetchHttpClient.layer,
  ReactNativeCryptoLayer,
  Gzip.Gzip.Default,
  ServerConnection.layer,
  ReadCache.layer,
  SessionStore.layer,
  NavigationLayer
);

const AppServicesLayer = Layer.mergeAll(
  RemoteDomainLayer,
  SessionLayer,
  AccountLayer,
  ServerDataLayer,
  LegacyDeviceDatabaseLayer,
  DataChangesLayer,
  ConnectivityLayer
).pipe(Layer.provideMerge(LiveConnection.layer));

export const AppLayer = AppServicesLayer.pipe(
  Layer.provideMerge(PlatformLayer)
);

export const RuntimeClient = ManagedRuntime.make(AppLayer);

export type RuntimeClient = typeof RuntimeClient;
