import { Context, Effect, Layer, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import type { GitHubAppConfig } from "../config.ts";

export class GitHubLoginFailed extends Schema.TaggedError<GitHubLoginFailed>()(
  "GitHubLoginFailed",
  { message: Schema.String }
) {}

const AccessTokenResponse = Schema.Struct({ access_token: Schema.String });
const UserResponse = Schema.Struct({ id: Schema.Int });

export class GitHub extends Context.Service<
  GitHub,
  {
    readonly accountIdForCode: (options: {
      readonly app: GitHubAppConfig;
      readonly code: string;
      readonly redirectUri: string;
    }) => Effect.Effect<string, GitHubLoginFailed>;
  }
>()("@mai/server/GitHub") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk
      );
      return GitHub.of({
        accountIdForCode: ({ app, code, redirectUri }) =>
          Effect.gen(function* () {
            const token = yield* client
              .execute(
                HttpClientRequest.post(
                  "https://github.com/login/oauth/access_token"
                ).pipe(
                  HttpClientRequest.acceptJson,
                  HttpClientRequest.bodyUrlParams({
                    client_id: app.clientId,
                    client_secret: Redacted.value(app.clientSecret),
                    code,
                    redirect_uri: redirectUri,
                  })
                )
              )
              .pipe(
                Effect.flatMap(
                  HttpClientResponse.schemaBodyJson(AccessTokenResponse)
                )
              );
            const user = yield* client
              .execute(
                HttpClientRequest.get("https://api.github.com/user").pipe(
                  HttpClientRequest.bearerToken(token.access_token),
                  HttpClientRequest.setHeaders({
                    accept: "application/vnd.github+json",
                    "user-agent": "mai-server",
                  })
                )
              )
              .pipe(
                Effect.flatMap(HttpClientResponse.schemaBodyJson(UserResponse))
              );
            return String(user.id);
          }).pipe(
            Effect.mapError(
              () =>
                new GitHubLoginFailed({
                  message: "GitHub did not confirm the sign-in.",
                })
            )
          ),
      });
    })
  );
}
