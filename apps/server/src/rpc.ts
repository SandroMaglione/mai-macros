import { CurrentCaller } from "@mai/api/caller";
import { MaiRpcs } from "@mai/api/rpc/index";
import { RpcAuthentication } from "@mai/api/rpc/authentication";
import { RpcWriteSeam } from "@mai/api/rpc/write-seam";
import { RequiredScope } from "@mai/api/scopes";
import { DomainHandlersLayer } from "@mai/api/server/index";
import { Context, Effect, Layer } from "effect";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { authorize, bearerFromHeader } from "./authorize.ts";
import { ClientAddressHeader } from "./limits.ts";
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
          Effect.provideService(effect, CurrentCaller, caller)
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
      Context.get(rpc.annotations, RequiredScope) === "read"
        ? effect
        : writes.run({ operation: rpc._tag, payload, effect })
    );
  })
);

export const RpcRoutes = RpcServer.layerHttp({
  group: MaiRpcs,
  path: "/rpc",
  protocol: "http",
}).pipe(
  Layer.provide(DomainHandlersLayer),
  Layer.provide(Layer.mergeAll(RpcAuthenticationLive, RpcWriteSeamLive)),
  Layer.provide(RpcSerialization.layerJson)
);
