import type { CredentialId } from "@mai/api/caller";
import { SocketMessage } from "@mai/api/http/api";
import type { Revision } from "@mai/api/http/api";
import { Clock, Context, Effect, Layer, Order, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { MaxSocketsPerCredential } from "../limits.ts";
import { DurableObjectContext } from "./durable-object-state.ts";

const encodeMessage = Schema.encodeEffect(Schema.fromJsonString(SocketMessage));

export const RevokedSocketCloseCode = 4001;
export const ReplacedSocketCloseCode = 4002;

const SocketAttachment = Schema.Struct({ openedAt: Schema.Number });

const decodeAttachment = Schema.decodeUnknownEffect(SocketAttachment);

const ActiveCredentialRow = Schema.Struct({ id: Schema.String });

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
      const sql = yield* SqlClient.SqlClient;

      const activeCredentials = SqlSchema.findAll({
        Request: Schema.Struct({ now: Schema.Int }),
        Result: ActiveCredentialRow,
        execute: ({ now }) => sql`
          SELECT id FROM mai_server_credentials
          WHERE revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > ${now})
        `,
      });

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

      const closeOldest = Effect.fn("Sockets.closeOldest")(function* (options: {
        readonly credentialId: CredentialId;
        readonly keep: WebSocket;
      }) {
        const others = state
          .getWebSockets(options.credentialId)
          .filter(
            (socket) =>
              socket !== options.keep && socket.readyState === WebSocket.OPEN
          );
        const excess = others.length - (MaxSocketsPerCredential - 1);
        if (excess <= 0) {
          return;
        }
        const opened = yield* Effect.forEach(others, (socket) =>
          decodeAttachment(socket.deserializeAttachment()).pipe(
            Effect.map((attachment) => attachment.openedAt),
            Effect.orElseSucceed(() => 0),
            Effect.map((openedAt) => ({ socket, openedAt }))
          )
        );
        opened
          .toSorted(Order.mapInput(Order.Number, (entry) => entry.openedAt))
          .slice(0, excess)
          .forEach(({ socket }) =>
            socket.close(
              ReplacedSocketCloseCode,
              "Too many sockets for this credential"
            )
          );
      });

      return Sockets.of({
        accept: ({ credentialId, revision }) =>
          Effect.gen(function* () {
            const openedAt = yield* Clock.currentTimeMillis;
            const pair = new WebSocketPair();
            const client = pair[0];
            const server = pair[1];
            state.acceptWebSocket(server, [credentialId]);
            server.serializeAttachment({ openedAt });
            yield* closeOldest({ credentialId, keep: server });
            yield* send({ socket: server, revision });
            return new Response(null, { status: 101, webSocket: client });
          }),
        broadcast: (revision) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const active = (yield* activeCredentials({ now })).map(
              (row) => row.id
            );
            yield* Effect.forEach(
              state.getWebSockets(),
              (socket) => {
                const credentialId = state.getTags(socket)[0];
                return credentialId !== undefined &&
                  active.includes(credentialId)
                  ? send({ socket, revision })
                  : Effect.sync(() =>
                      socket.close(
                        RevokedSocketCloseCode,
                        "Credential expired or revoked"
                      )
                    );
              },
              { discard: true }
            );
          }).pipe(
            Effect.catch((cause) =>
              Effect.logWarning(
                "No socket received the revision: the active credentials could not be read",
                cause
              )
            )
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
