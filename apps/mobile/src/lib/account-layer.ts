import { Effect, Layer, Option, Stream } from "effect";
import type { HttpClient } from "effect/http";

import { Account, AccountFailure } from "@/machines/services/account";

import { LiveConnection } from "./live-connection-layer.ts";
import {
  httpFailureMessage,
  isUnauthenticatedFailure,
  signedInApiClient,
} from "./server-api.ts";
import { ServerConnection } from "./server-connection.ts";

export const AccountLayer = Layer.effect(
  Account,
  Effect.gen(function* () {
    const connection = yield* ServerConnection;
    const live = yield* LiveConnection;
    const platform = yield* Effect.context<HttpClient.HttpClient>();

    const call = <A, E, R extends HttpClient.HttpClient | ServerConnection>(
      effect: Effect.Effect<A, E, R>
    ) =>
      effect.pipe(
        Effect.tapError((error) =>
          isUnauthenticatedFailure(error) ? connection.expire : Effect.void
        ),
        Effect.mapError(
          (error) => new AccountFailure({ message: httpFailureMessage(error) })
        ),
        Effect.provideContext(platform),
        Effect.provideService(ServerConnection, connection)
      );

    return Account.of({
      serverUrl: connection.current.pipe(
        Effect.map((current) =>
          Option.match(current, {
            onNone: () => "",
            onSome: (credentials) => credentials.serverUrl,
          })
        )
      ),
      profile: call(
        Effect.flatMap(signedInApiClient, (client) => client.session.me())
      ),
      credentials: call(
        Effect.flatMap(signedInApiClient, (client) =>
          client.session.listCredentials()
        )
      ),
      createToken: (input) =>
        call(
          Effect.flatMap(signedInApiClient, (client) =>
            client.session.createToken({ payload: input })
          )
        ),
      revoke: (credentialId) =>
        call(
          Effect.flatMap(signedInApiClient, (client) =>
            client.session.revokeCredential({ params: { id: credentialId } })
          )
        ),
      connectedApps: call(
        Effect.flatMap(signedInApiClient, (client) =>
          client.connections.listConnections()
        )
      ),
      disconnectApp: (connectionId) =>
        call(
          Effect.flatMap(signedInApiClient, (client) =>
            client.connections.revokeConnection({
              params: { id: connectionId },
            })
          )
        ),
      connection: live.status.pipe(Stream.changes),
    });
  })
);
