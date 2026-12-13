import { McpPath } from "@mai/api/http/oauth";
import { Effect, MutableHashMap, Option, Schema } from "effect";

import { ClientAddressHeader, routePath } from "../limits.ts";

const SessionHeader = "mcp-session-id";
const ProtocolHeader = "mcp-protocol-version";
const MaxAliases = 512;
const DefaultProtocolVersion = "2025-03-26";

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
);

const _forward = (options: {
  readonly request: Request;
  readonly body: ArrayBuffer;
  readonly sessionId: string;
}) => {
  const headers = new Headers(options.request.headers);
  headers.set(SessionHeader, options.sessionId);
  return new Request(options.request.url, {
    method: options.request.method,
    headers,
    body: options.body,
  });
};

const _withSessionHeader = (options: {
  readonly response: Response;
  readonly sessionId: string;
}) => {
  if (!options.response.headers.has(SessionHeader)) {
    return options.response;
  }
  const response = new Response(options.response.body, options.response);
  response.headers.set(SessionHeader, options.sessionId);
  return response;
};

export const makeMcpSessionRestore = (
  handler: (request: Request) => Promise<Response>
) => {
  const aliases = MutableHashMap.empty<string, string>();
  const serve = (request: Request) => Effect.promise(() => handler(request));

  const restore = (options: {
    readonly request: Request;
    readonly sessionId: string;
  }) =>
    Effect.gen(function* () {
      const protocolVersion =
        options.request.headers.get(ProtocolHeader) ?? DefaultProtocolVersion;
      const headers = new Headers({
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        [ProtocolHeader]: protocolVersion,
      });
      const authorization = options.request.headers.get("authorization");
      if (authorization !== null) {
        headers.set("authorization", authorization);
      }
      const clientAddress = options.request.headers.get(ClientAddressHeader);
      if (clientAddress !== null) {
        headers.set(ClientAddressHeader, clientAddress);
      }
      const initialize = yield* encodeJson({
        jsonrpc: "2.0",
        id: `restore-${options.sessionId}`,
        method: "initialize",
        params: {
          protocolVersion,
          capabilities: {},
          clientInfo: { name: "restored-session", version: "1.0.0" },
        },
      }).pipe(Effect.orDie);
      const initialized = yield* serve(
        new Request(options.request.url, {
          method: "POST",
          headers,
          body: initialize,
        })
      );
      yield* Effect.promise(() => initialized.arrayBuffer());
      const restored = initialized.headers.get(SessionHeader);
      if (initialized.status !== 200 || restored === null) {
        return Option.none<string>();
      }
      headers.set(SessionHeader, restored);
      const notification = yield* encodeJson({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }).pipe(Effect.orDie);
      const acknowledged = yield* serve(
        new Request(options.request.url, {
          method: "POST",
          headers,
          body: notification,
        })
      );
      yield* Effect.promise(() => acknowledged.arrayBuffer());
      if (MutableHashMap.size(aliases) >= MaxAliases) {
        MutableHashMap.clear(aliases);
      }
      MutableHashMap.set(aliases, options.sessionId, restored);
      return Option.some(restored);
    });

  return (request: Request): Promise<Response> =>
    Effect.runPromise(
      Effect.gen(function* () {
        const sessionId = request.headers.get(SessionHeader);
        if (
          request.method !== "POST" ||
          sessionId === null ||
          routePath(new URL(request.url).pathname) !== McpPath
        ) {
          return yield* serve(request);
        }
        const body = yield* Effect.promise(() => request.arrayBuffer());
        const target = Option.getOrElse(
          MutableHashMap.get(aliases, sessionId),
          () => sessionId
        );
        const first = yield* serve(
          _forward({ request, body, sessionId: target })
        );
        if (first.status !== 404) {
          return _withSessionHeader({ response: first, sessionId });
        }
        const restored = yield* restore({ request, sessionId });
        if (Option.isNone(restored)) {
          return first;
        }
        yield* Effect.promise(() => first.arrayBuffer());
        const retried = yield* serve(
          _forward({ request, body, sessionId: restored.value })
        );
        return _withSessionHeader({ response: retried, sessionId });
      })
    );
};
