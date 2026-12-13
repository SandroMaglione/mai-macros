import type { CredentialId } from "@mai/api/caller";
import { SocketMessage } from "@mai/api/http/api";
import type { Revision } from "@mai/api/http/api";
import { Context, Effect, Layer, Schema } from "effect";

import { DurableObjectContext } from "./durable-object-state.ts";

const encodeMessage = Schema.encodeEffect(Schema.fromJsonString(SocketMessage));

export const RevokedSocketCloseCode = 4001;

export class Sockets extends Context.Service<
  Sockets,
  {
    readonly accept: (options: {
      readonly credentialId: CredentialId;
      readonly revision: Revision;
    }) => Effect.Effect<Response>;
    readonly broadcast: (revision: Revision) => Effect.Effect<void>;
    readonly closeFor: (credentialId: CredentialId) => Effect.Effect<void>;
  }
>()("@mai/server/Sockets") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const state = yield* DurableObjectContext;
      const send = ({
        socket,
        revision,
      }: {
        readonly socket: WebSocket;
        readonly revision: Revision;
      }) =>
        encodeMessage({ _tag: "Revision", revision }).pipe(
          Effect.flatMap((message) =>
            Effect.try({
              try: () => socket.send(message),
              catch: (cause) => cause,
            })
          ),
          Effect.catch((cause) =>
            Effect.logDebug("A socket could not receive the revision", cause)
          )
        );
      return Sockets.of({
        accept: ({ credentialId, revision }) =>
          Effect.gen(function* () {
            const pair = new WebSocketPair();
            const client = pair[0];
            const server = pair[1];
            state.acceptWebSocket(server, [credentialId]);
            yield* send({ socket: server, revision });
            return new Response(null, { status: 101, webSocket: client });
          }),
        broadcast: (revision) =>
          Effect.forEach(
            state.getWebSockets(),
            (socket) => send({ socket, revision }),
            { discard: true }
          ),
        closeFor: (credentialId) =>
          Effect.sync(() =>
            state
              .getWebSockets(credentialId)
              .forEach((socket) =>
                socket.close(RevokedSocketCloseCode, "Credential revoked")
              )
          ),
      });
    })
  );
}
