import { MaiHttpApi } from "@mai/api/http/api";
import { Effect, Option, Predicate, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { ServerConnection } from "./server-connection.ts";

export class NotSignedIn extends Schema.TaggedError<NotSignedIn>()(
  "NotSignedIn",
  {}
) {}

const _tagOf = (value: unknown) =>
  Predicate.hasProperty(value, "_tag") && Predicate.isString(value._tag)
    ? value._tag
    : "";

export const isUnauthenticatedFailure = (error: unknown) =>
  _tagOf(error) === "Unauthenticated" || _tagOf(error) === "NotSignedIn";

export const httpFailureMessage = (error: unknown) => {
  const tag = _tagOf(error);
  if (tag === "Unauthenticated" || tag === "NotSignedIn") {
    return "Signed out. Your session is no longer valid; sign in again.";
  }
  if (tag === "ConnectionNotFound") {
    return "Already disconnected. That app has no access anymore.";
  }
  if (tag === "Forbidden") {
    return "Not allowed. Only a signed-in session can do this.";
  }
  if (
    tag === "HttpClientError" &&
    Predicate.hasProperty(error, "reason") &&
    _tagOf(error.reason) === "TransportError"
  ) {
    return "No connection. Mai cannot reach the server; check your network and try again.";
  }
  if (tag === "SchemaError" || tag === "HttpApiDecodeError") {
    return "Unexpected answer. The server answered in a way this app cannot read.";
  }
  if (
    Predicate.hasProperty(error, "message") &&
    Predicate.isString(error.message) &&
    (tag === "ImportRejected" || tag === "CredentialNotFound")
  ) {
    return error.message;
  }
  return "Server problem. The server could not complete the request; try again in a moment.";
};

export const serverApiClient = (options: {
  readonly serverUrl: string;
  readonly token: Option.Option<Redacted.Redacted<string>>;
}) =>
  HttpApiClient.make(MaiHttpApi, {
    baseUrl: options.serverUrl,
    transformClient: (client) =>
      Option.match(options.token, {
        onNone: () => client,
        onSome: (token) =>
          HttpClient.mapRequest(
            client,
            HttpClientRequest.bearerToken(Redacted.value(token))
          ),
      }),
  });

export const signedInApiClient = Effect.gen(function* () {
  const connection = yield* ServerConnection;
  const credentials = yield* connection.current;
  if (Option.isNone(credentials)) {
    return yield* new NotSignedIn();
  }
  return yield* serverApiClient({
    serverUrl: credentials.value.serverUrl,
    token: Option.some(credentials.value.token),
  });
});
