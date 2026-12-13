import { SocketMessage } from "@mai/api/http/api";
import type { Revision } from "@mai/api/http/api";
import {
  Cause,
  Effect,
  Option,
  Predicate,
  Queue,
  Redacted,
  Schema,
  Stream,
} from "effect";

import { RevisionSocketFailure } from "./revision-feed.ts";
import type { RevisionTransport } from "./revision-feed.ts";

const RevokedCloseCode = 4001;

const HeaderWebSocket: new (
  url: string,
  protocols: string | undefined,
  options: { readonly headers: Record<string, string> }
) => {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  close: () => void;
} = WebSocket;

const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(SocketMessage)
);

const _failureFrom = (message: string) =>
  new RevisionSocketFailure({
    reason: /\b40[13]\b/.test(message) ? "Unauthorized" : "Unreachable",
    message,
  });

export const WebSocketRevisionTransport: RevisionTransport = {
  connect: (credentials) =>
    Stream.callback<Revision, RevisionSocketFailure>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const url = new URL("/sync/socket", credentials.serverUrl);
          url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
          const socket = new HeaderWebSocket(url.toString(), undefined, {
            headers: {
              authorization: `Bearer ${Redacted.value(credentials.token)}`,
            },
          });
          socket.onmessage = (event) => {
            Option.map(decodeMessage(event.data), (message) =>
              Queue.offerUnsafe(queue, message.revision)
            );
          };
          socket.onerror = (event) => {
            Queue.failCauseUnsafe(
              queue,
              Cause.fail(
                _failureFrom(
                  Predicate.hasProperty(event, "message") &&
                    Predicate.isString(event.message)
                    ? event.message
                    : "The live connection failed."
                )
              )
            );
          };
          socket.onclose = (event) => {
            if (event.code === RevokedCloseCode) {
              Queue.failCauseUnsafe(
                queue,
                Cause.fail(_failureFrom("401 The credential was revoked."))
              );
              return;
            }
            Queue.endUnsafe(queue);
          };
          return socket;
        }),
        (socket) =>
          Effect.sync(() => {
            socket.onmessage = null;
            socket.onerror = null;
            socket.onclose = null;
            socket.close();
          })
      )
    ),
};
