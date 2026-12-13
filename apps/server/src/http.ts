import { CurrentCaller } from "@mai/api/caller";
import {
  DevLoginDisabled,
  ImportRejected,
  Unauthenticated,
} from "@mai/api/errors";
import {
  MaiHttpApi,
  OwnerProfile,
  RevisionHeader,
  RevisionState,
} from "@mai/api/http/api";
import { HttpAuthentication, SessionOnly } from "@mai/api/http/authentication";
import { OAuthConsentPath } from "@mai/api/http/oauth";
import { Backups } from "@mai/nutrition/services/backup";
import { Context, Effect, Layer, Option } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import * as SqlClient from "effect/sql/SqlClient";

import { authorize } from "./authorize.ts";
import {
  LoginCookie,
  LoginCookieOptions,
  OAuthLoginPrefix,
  gitHubAuthorizeUrl,
  gitHubCallbackUrl,
  originOf,
  withQuery,
} from "./github-login.ts";
import { ConnectionsHandlers, OAuthHandlers } from "./oauth/handlers.ts";
import { messagePage } from "./oauth/pages.ts";
import { OAuthStore } from "./oauth/store.ts";
import { ServerConfig } from "./config.ts";
import { ClientAddressHeader } from "./limits.ts";
import { AuthFailures } from "./services/auth-failures.ts";
import { gzip, textFromUpload } from "./snapshot.ts";
import { Credentials } from "./services/credentials.ts";
import { GitHub } from "./services/github.ts";
import { Logins } from "./services/logins.ts";
import { OwnerSettings } from "./services/owner-settings.ts";
import { Revisions } from "./services/revisions.ts";
import { Sockets } from "./services/sockets.ts";
import { Writes } from "./services/writes.ts";

const HttpAuthenticationLive = Layer.effect(
  HttpAuthentication,
  Effect.gen(function* () {
    const credentials = yield* Credentials;
    const failures = yield* AuthFailures;
    return HttpAuthentication.of({
      bearer: (httpEffect, { credential, endpoint }) =>
        HttpServerRequest.HttpServerRequest.pipe(
          Effect.flatMap((request) =>
            authorize({
              token: Option.some(credential),
              annotations: endpoint.annotations,
              sessionOnly: Context.get(endpoint.annotations, SessionOnly),
              clientAddress: request.headers[ClientAddressHeader] ?? "unknown",
            })
          ),
          Effect.provideService(Credentials, credentials),
          Effect.provideService(AuthFailures, failures),
          Effect.flatMap((caller) =>
            Effect.provideService(httpEffect, CurrentCaller, caller)
          )
        ),
    });
  })
);

const AuthHandlers = HttpApiBuilder.group(
  MaiHttpApi,
  "auth",
  Effect.fn(function* (handlers) {
    const config = yield* ServerConfig;
    const logins = yield* Logins;
    const github = yield* GitHub;
    const credentials = yield* Credentials;
    const oauth = yield* OAuthStore;
    return handlers.handleAll({
      githubStart: ({ query, request }) =>
        Effect.gen(function* () {
          if (query.redirect_uri !== config.appRedirectUri) {
            return HttpServerResponse.text("Unknown redirect_uri.", {
              status: 400,
            });
          }
          if (Option.isNone(config.gitHubApp)) {
            return HttpServerResponse.text("GitHub sign-in is not set up.", {
              status: 503,
            });
          }
          const login = yield* logins.start({
            codeChallenge: query.code_challenge,
            redirectUri: query.redirect_uri,
          });
          return yield* HttpServerResponse.redirect(
            gitHubAuthorizeUrl({
              clientId: config.gitHubApp.value.clientId,
              request,
              state: login.state,
            })
          ).pipe(
            HttpServerResponse.setCookie(LoginCookie, login.browserBinding, {
              ...LoginCookieOptions,
              maxAge: "10 minutes",
            })
          );
        }).pipe(Effect.orDie),
      githubCallback: ({ query, request }) =>
        Effect.gen(function* () {
          const browserBinding = request.cookies[LoginCookie];
          const pending =
            query.state === undefined || browserBinding === undefined
              ? Option.none()
              : yield* logins.takePending({
                  state: query.state,
                  browserBinding,
                });
          if (Option.isNone(pending) || Option.isNone(config.gitHubApp)) {
            return yield* HttpServerResponse.text(
              "This sign-in expired or was started in another browser. Start again from the app.",
              { status: 400 }
            ).pipe(
              HttpServerResponse.expireCookie(LoginCookie, LoginCookieOptions)
            );
          }
          if (pending.value.redirectUri.startsWith(OAuthLoginPrefix)) {
            const ownerAccount =
              query.code === undefined
                ? Option.none<string>()
                : yield* github
                    .accountIdForCode({
                      app: config.gitHubApp.value,
                      code: query.code,
                      redirectUri: gitHubCallbackUrl(request),
                    })
                    .pipe(Effect.option);
            const verified =
              Option.isSome(ownerAccount) &&
              ownerAccount.value === config.ownerGitHubAccountId &&
              (yield* oauth.markOwnerVerified(
                pending.value.redirectUri.slice(OAuthLoginPrefix.length)
              ));
            if (!verified) {
              yield* Effect.logWarning(
                "A GitHub sign-in for OAuth was refused"
              );
            }
            return yield* (
              verified
                ? HttpServerResponse.redirect(
                    withQuery({
                      base: `${originOf(request)}${OAuthConsentPath}`,
                      query: {
                        request: pending.value.redirectUri.slice(
                          OAuthLoginPrefix.length
                        ),
                      },
                    })
                  )
                : messagePage({
                    title: "Not allowed",
                    message:
                      "Only the owner of this Mai server can approve connections.",
                    status: 403,
                  })
            ).pipe(
              HttpServerResponse.expireCookie(LoginCookie, LoginCookieOptions)
            );
          }
          const deny = yield* HttpServerResponse.redirect(
            withQuery({
              base: pending.value.redirectUri,
              query: { error: "access_denied" },
            })
          ).pipe(
            HttpServerResponse.expireCookie(LoginCookie, LoginCookieOptions)
          );
          if (query.code === undefined) {
            return deny;
          }
          const accountId = yield* github
            .accountIdForCode({
              app: config.gitHubApp.value,
              code: query.code,
              redirectUri: gitHubCallbackUrl(request),
            })
            .pipe(Effect.option);
          if (
            Option.isNone(accountId) ||
            accountId.value !== config.ownerGitHubAccountId
          ) {
            yield* Effect.logWarning("A GitHub sign-in was refused");
            return deny;
          }
          const code = yield* logins.issueCode(pending.value.codeChallenge);
          return yield* HttpServerResponse.redirect(
            withQuery({ base: pending.value.redirectUri, query: { code } })
          ).pipe(
            HttpServerResponse.expireCookie(LoginCookie, LoginCookieOptions)
          );
        }).pipe(Effect.orDie),
      token: ({ payload }) =>
        Effect.gen(function* () {
          const redeemed = yield* logins.redeemCode({
            code: payload.code,
            codeVerifier: payload.codeVerifier,
          });
          if (!redeemed) {
            return yield* new Unauthenticated({
              message: "The sign-in code is invalid or expired.",
            });
          }
          return yield* credentials.issue({
            kind: "session",
            name: payload.deviceName,
            scope: "admin",
          });
        }).pipe(Effect.catchTag("SqlError", Effect.die)),
      devLogin: ({ payload }) =>
        Effect.gen(function* () {
          if (!config.devLoginEnabled) {
            return yield* new DevLoginDisabled({
              message: "The development login is disabled on this server.",
            });
          }
          return yield* credentials.issue({
            kind: "session",
            name: payload.deviceName,
            scope: "admin",
          });
        }).pipe(Effect.catchTag("SqlError", Effect.die)),
    });
  })
);

const SessionHandlers = HttpApiBuilder.group(
  MaiHttpApi,
  "session",
  Effect.fn(function* (handlers) {
    const credentials = yield* Credentials;
    const settings = yield* OwnerSettings;
    const profile = Effect.gen(function* () {
      const caller = yield* CurrentCaller;
      const timeZone = yield* settings.timeZone;
      return new OwnerProfile({ caller, timeZone });
    });
    return handlers.handleAll({
      logout: () =>
        Effect.gen(function* () {
          const caller = yield* CurrentCaller;
          yield* credentials.revoke(caller.id);
        }).pipe(Effect.orDie),
      me: () => profile.pipe(Effect.orDie),
      setTimeZone: ({ payload }) =>
        settings
          .setTimeZone(payload.timeZone)
          .pipe(Effect.andThen(profile), Effect.orDie),
      listCredentials: () => credentials.list.pipe(Effect.orDie),
      createToken: ({ payload }) =>
        credentials
          .issue({ kind: "token", name: payload.name, scope: payload.scope })
          .pipe(Effect.orDie),
      revokeCredential: ({ params }) =>
        credentials
          .revoke(params.id)
          .pipe(Effect.catchTag("SqlError", Effect.die)),
    });
  })
);

const SyncHandlers = HttpApiBuilder.group(
  MaiHttpApi,
  "sync",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;
    const revisions = yield* Revisions;
    const backups = yield* Backups;
    const writes = yield* Writes;
    const sockets = yield* Sockets;
    return handlers.handleAll({
      revision: () =>
        revisions.current.pipe(
          Effect.map((revision) => new RevisionState({ revision })),
          Effect.orDie
        ),
      snapshot: () =>
        Effect.gen(function* () {
          const { revision, exported } = yield* sql.withTransaction(
            Effect.all({
              revision: revisions.current,
              exported: backups.exportToJson(),
            })
          );
          const body = yield* gzip(exported.json);
          return HttpServerResponse.uint8Array(body, {
            contentType: "application/gzip",
            headers: { [RevisionHeader]: String(revision) },
          });
        }).pipe(Effect.orDie),
      import: ({ payload }) =>
        Effect.gen(function* () {
          const json = yield* textFromUpload(payload).pipe(
            Effect.catchTags({
              ByteLimitExceeded: ({ limitBytes }) =>
                Effect.fail(
                  new ImportRejected({
                    message: `The backup is larger than ${limitBytes / (1024 * 1024)} MiB once decompressed.`,
                  })
                ),
              StreamUnreadable: () =>
                Effect.fail(
                  new ImportRejected({
                    message: "The upload is not a readable backup file.",
                  })
                ),
            })
          );
          yield* writes.run({
            operation: "Sync.import",
            payload: { bytes: payload.byteLength },
            effect: backups.importFromJson({ input: { json } }),
            capture: false,
          });
          const revision = yield* revisions.current.pipe(Effect.orDie);
          return new RevisionState({ revision });
        }).pipe(
          Effect.catchTags({
            SchemaError: (error) =>
              Effect.fail(new ImportRejected({ message: error.message })),
            BackupIntegrityError: (error) =>
              Effect.fail(new ImportRejected({ message: error.detail })),
            CustomPlanMealsMigrationError: (error) =>
              Effect.fail(new ImportRejected({ message: error.detail })),
            AppDataStoreError: Effect.die,
          })
        ),
      socket: ({ request }) =>
        Effect.gen(function* () {
          if (request.headers.upgrade?.toLowerCase() !== "websocket") {
            return HttpServerResponse.text("Expected a WebSocket upgrade.", {
              status: 426,
            });
          }
          const caller = yield* CurrentCaller;
          const revision = yield* revisions.current;
          const response = yield* sockets.accept({
            credentialId: caller.id,
            revision,
          });
          return HttpServerResponse.raw(response);
        }).pipe(Effect.orDie),
    });
  })
);

export const HttpApiRoutes = HttpApiBuilder.layer(MaiHttpApi).pipe(
  Layer.provide([
    AuthHandlers,
    SessionHandlers,
    SyncHandlers,
    OAuthHandlers,
    ConnectionsHandlers,
  ]),
  Layer.provide(HttpAuthenticationLive),
  Layer.provide(HttpServer.layerServices)
);
