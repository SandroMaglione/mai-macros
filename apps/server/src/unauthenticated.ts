import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

import { DefaultBodyLimitBytes, readWithin } from "./limits.ts";
import { TokenPattern } from "./services/credentials.ts";

const RpcPath = "/rpc";

const UnauthenticatedMessage = "A valid bearer token is required.";

const RpcRequestEnvelope = Schema.fromJsonString(
  Schema.Struct({
    _tag: Schema.Literal("Request"),
    id: Schema.Union([Schema.Number, Schema.String]),
  })
);

const decodeRpcRequestEnvelope = Schema.decodeUnknownEffect(RpcRequestEnvelope);

export const hasServerToken = (authorization: string) => {
  const match = /^Bearer (\S+)$/.exec(authorization);
  return match !== null && TokenPattern.test(match[1] ?? "");
};

export const unauthenticatedResponse = (options: {
  readonly path: string;
  readonly method: string;
  readonly web: Request;
}) => {
  const plain = HttpServerResponse.jsonUnsafe(
    { _tag: "Unauthenticated", message: UnauthenticatedMessage },
    { status: 401 }
  );
  if (
    options.path !== RpcPath ||
    options.method !== "POST" ||
    options.web.body === null
  ) {
    return Effect.succeed(plain);
  }
  return readWithin({
    stream: options.web.body,
    limitBytes: DefaultBodyLimitBytes,
  }).pipe(
    Effect.map((body) => new TextDecoder().decode(body)),
    Effect.flatMap(decodeRpcRequestEnvelope),
    Effect.map((request) =>
      HttpServerResponse.jsonUnsafe([
        {
          _tag: "Exit",
          requestId: request.id,
          exit: {
            _tag: "Failure",
            cause: [
              {
                _tag: "Fail",
                error: {
                  _tag: "Unauthenticated",
                  message: UnauthenticatedMessage,
                },
              },
            ],
          },
        },
      ])
    ),
    Effect.orElseSucceed(() => plain)
  );
};
