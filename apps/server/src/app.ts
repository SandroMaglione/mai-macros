import { SqliteClient } from "@effect/sql-sqlite-do";
import { DomainServicesLayer } from "@mai/api/server/index";
import { SqliteStoresLayer } from "@mai/sqlite/layers/sqlite-data";
import { ConfigProvider, Layer } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient } from "effect/http";

import { ServerConfig } from "./config.ts";
import { AuthFailures } from "./services/auth-failures.ts";
import { HttpApiRoutes } from "./http.ts";
import { runServerMigrations } from "./migrations.ts";
import { RpcRoutes } from "./rpc.ts";
import { Credentials } from "./services/credentials.ts";
import { DurableObjectContext } from "./services/durable-object-state.ts";
import { GitHub } from "./services/github.ts";
import { Logins } from "./services/logins.ts";
import {
  OwnerSettings,
  OwnerTimeZoneLayer,
} from "./services/owner-settings.ts";
import { Revisions } from "./services/revisions.ts";
import { Secrets } from "./services/secrets.ts";
import { Sockets } from "./services/sockets.ts";
import { WriteHooks, Writes } from "./services/writes.ts";

export const makeAppLayer = ({
  state,
  env,
  failures,
}: {
  readonly state: DurableObjectState;
  readonly env: unknown;
  readonly failures: AuthFailures["Service"];
}) => {
  const Platform = Layer.mergeAll(
    Layer.succeed(DurableObjectContext, state),
    Layer.succeed(AuthFailures, failures),
    SqliteClient.layer({ storage: state.storage }),
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
    FetchHttpClient.layer,
    ServerConfig.layer.pipe(
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env)))
    )
  );
  const Storage = Layer.mergeAll(
    SqliteStoresLayer,
    Layer.effectDiscard(runServerMigrations)
  );
  const Core = Layer.mergeAll(Revisions.layer, Sockets.layer);
  const Sync = Writes.layer.pipe(Layer.provideMerge(WriteHooks.notifySockets));
  const Owner = OwnerTimeZoneLayer.pipe(
    Layer.provideMerge(OwnerSettings.layer)
  );
  const Auth = Layer.mergeAll(Credentials.layer, Logins.layer).pipe(
    Layer.provideMerge(Secrets.layer),
    Layer.provideMerge(GitHub.layer)
  );
  const Services = DomainServicesLayer.pipe(
    Layer.provideMerge(Layer.mergeAll(Sync, Owner, Auth)),
    Layer.provideMerge(Core)
  );
  return Layer.mergeAll(RpcRoutes, HttpApiRoutes).pipe(
    Layer.provide(Services),
    Layer.provide(Storage),
    Layer.provide(Platform)
  );
};
