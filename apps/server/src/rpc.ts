import { CurrentCaller } from "@mai/api/caller";
import { MaiRpcs } from "@mai/api/rpc/index";
import { RpcAuthentication } from "@mai/api/rpc/authentication";
import { RpcWriteSeam } from "@mai/api/rpc/write-seam";
import { RequiredScope, ServerStateOnly } from "@mai/api/scopes";
import { DomainHandlersLayer } from "@mai/api/server/index";
import { ServerFeatureHandlersLayer } from "@mai/api/server/server-features";
import { Context, Effect, Layer, Option } from "effect";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { authorize, bearerFromHeader } from "./authorize.ts";
import { ClientAddressHeader } from "./limits.ts";
import { ActiveCaller } from "./services/active-caller.ts";
import { AuthFailures } from "./services/auth-failures.ts";
import { Credentials } from "./services/credentials.ts";
import { Writes } from "./services/writes.ts";

const RpcAuthenticationLive = Layer.effect(
  RpcAuthentication,
  Effect.gen(function* () {
    const credentials = yield* Credentials;
    const failures = yield* AuthFailures;
    return RpcAuthentication.of((effect, { rpc, headers }) =>
      authorize({
        token: bearerFromHeader(headers.authorization),
        annotations: rpc.annotations,
        sessionOnly: false,
        clientAddress: headers[ClientAddressHeader] ?? "unknown",
      }).pipe(
        Effect.provideService(Credentials, credentials),
        Effect.provideService(AuthFailures, failures),
        Effect.flatMap((caller) =>
          effect.pipe(
            Effect.provideService(CurrentCaller, caller),
            Effect.provideService(ActiveCaller, Option.some(caller))
          )
        )
      )
    );
  })
);

const RpcWriteSeamLive = Layer.effect(
  RpcWriteSeam,
  Effect.gen(function* () {
    const writes = yield* Writes;
    return RpcWriteSeam.of((effect, { rpc, payload }) =>
      Context.get(rpc.annotations, RequiredScope) === "read" ||
      Context.get(rpc.annotations, ServerStateOnly)
        ? effect
        : writes.runRpc({ operation: rpc._tag, payload, effect })
    );
  })
);

export const RpcRoutes = RpcServer.layerHttp({
  group: MaiRpcs,
  path: "/rpc",
  protocol: "http",
}).pipe(
  Layer.provide(DomainHandlersLayer),
  Layer.provide(ServerFeatureHandlersLayer),
  Layer.provide(Layer.mergeAll(RpcAuthenticationLive, RpcWriteSeamLive)),
  Layer.provide(RpcSerialization.layerJson)
);
