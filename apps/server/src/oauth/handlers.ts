import { MaiHttpApi } from "@mai/api/http/api";
import {
  AuthorizationServerMetadata,
  McpPath,
  OAuthAuthorizePath,
  OAuthConsentPath,
  OAuthRegisterPath,
  OAuthTokenPath,
  ProtectedResourceMetadata,
} from "@mai/api/http/oauth";
import type { ConnectionScope } from "@mai/api/http/oauth";
import { Effect, Option } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { ServerConfig } from "../config.ts";
import {
  LoginCookie,
  LoginCookieOptions,
  OAuthLoginPrefix,
  gitHubAuthorizeUrl,
  originOf,
  withQuery,
} from "../github-login.ts";
import { Logins } from "../services/logins.ts";
import { OAuthConfig, isLoopbackRedirect } from "./config.ts";
import { consentPage, messagePage } from "./pages.ts";
import { OAuthStore, parseRequestedScope } from "./store.ts";

const RequestCookie = "__Host-mai-oauth";

const RequestCookieOptions = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "lax",
} as const;

const PkceChallengePattern = /^[A-Za-z0-9_-]{43}$/;

const MaxStateLength = 2048;

export const mcpResourceOf = (origin: string) => `${origin}${McpPath}`;

const _withoutPort = (uri: string) => {
  const url = new URL(uri);
  url.port = "";
  return url.toString();
};

export const redirectMatches = (options: {
  readonly registered: readonly string[];
  readonly requested: string;
}) =>
  options.registered.includes(options.requested) ||
  (isLoopbackRedirect(options.requested) &&
    options.registered.some(
      (uri) =>
        isLoopbackRedirect(uri) &&
        _withoutPort(uri) === _withoutPort(options.requested)
    ));

const _invalidRequestPage = (message: string) =>
  messagePage({
    title: "This connection request is invalid",
    message,
    status: 400,
  });

const _protectedResource = (origin: string) =>
  new ProtectedResourceMetadata({
    resource: mcpResourceOf(origin),
    authorization_servers: [origin],
    scopes_supported: ["agent", "read"],
    bearer_methods_supported: ["header"],
    resource_name: "Mai",
  });

export const OAuthHandlers = HttpApiBuilder.group(
  MaiHttpApi,
  "oauth",
  Effect.fn(function* (handlers) {
    const config = yield* ServerConfig;
    const oauthConfig = yield* OAuthConfig;
    const store = yield* OAuthStore;
    const logins = yield* Logins;
    return handlers.handleAll({
      protectedResource: ({ request }) =>
        Effect.succeed(_protectedResource(originOf(request))),
      mcpProtectedResource: ({ request }) =>
        Effect.succeed(_protectedResource(originOf(request))),
      authorizationServer: ({ request }) => {
        const origin = originOf(request);
        return Effect.succeed(
          new AuthorizationServerMetadata({
            issuer: origin,
            authorization_endpoint: `${origin}${OAuthAuthorizePath}`,
            token_endpoint: `${origin}${OAuthTokenPath}`,
            registration_endpoint: `${origin}${OAuthRegisterPath}`,
            response_types_supported: ["code"],
            response_modes_supported: ["query"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: ["none"],
            scopes_supported: ["agent", "read"],
            client_id_metadata_document_supported: false,
            authorization_response_iss_parameter_supported: true,
          })
        );
      },
      register: ({ payload }) =>
        store.register(payload).pipe(Effect.catchTag("SqlError", Effect.die)),
      authorize: ({ query, request }) =>
        Effect.gen(function* () {
          const origin = originOf(request);
          const client =
            query.client_id === undefined
              ? Option.none()
              : yield* store.findClient(query.client_id);
          if (Option.isNone(client)) {
            return _invalidRequestPage(
              "The app is not registered with this server. Start connecting again from the app."
            );
          }
          const redirectUri = query.redirect_uri;
          if (
            redirectUri === undefined ||
            !oauthConfig.redirectAllowed(redirectUri) ||
            !redirectMatches({
              registered: client.value.redirectUris,
              requested: redirectUri,
            })
          ) {
            return _invalidRequestPage(
              "The app asked to return to an address it did not register, or one this server does not allow."
            );
          }
          if (
            query.state !== undefined &&
            query.state.length > MaxStateLength
          ) {
            return _invalidRequestPage(
              "The app sent a state value this server does not accept. Start connecting again from the app."
            );
          }
          const refuse = (options: {
            readonly error: string;
            readonly description: string;
          }) =>
            HttpServerResponse.redirect(
              withQuery({
                base: redirectUri,
                query: {
                  error: options.error,
                  error_description: options.description,
                  iss: origin,
                  ...(query.state === undefined ? {} : { state: query.state }),
                },
              })
            );
          if (query.response_type !== "code") {
            return refuse({
              error: "unsupported_response_type",
              description: "Only response_type=code is supported.",
            });
          }
          if (
            query.code_challenge_method !== "S256" ||
            query.code_challenge === undefined ||
            !PkceChallengePattern.test(query.code_challenge)
          ) {
            return refuse({
              error: "invalid_request",
              description: "PKCE with code_challenge_method=S256 is required.",
            });
          }
          const resource = mcpResourceOf(origin);
          if (
            query.resource !== undefined &&
            query.resource !== resource &&
            query.resource !== `${resource}/`
          ) {
            return refuse({
              error: "invalid_target",
              description: `This server issues tokens only for ${resource}.`,
            });
          }
          const gitHubApp = config.gitHubApp;
          if (Option.isNone(gitHubApp) && !config.devLoginEnabled) {
            return messagePage({
              title: "Sign-in is not set up",
              message: "This server has no GitHub sign-in configured.",
              status: 503,
            });
          }
          const started = yield* store.start({
            clientId: client.value.clientId,
            redirectUri,
            codeChallenge: query.code_challenge,
            state: query.state ?? null,
            requestedScope: parseRequestedScope(query.scope),
            resource,
            ownerVerified: Option.isNone(gitHubApp),
          });
          if (Option.isNone(gitHubApp)) {
            return yield* HttpServerResponse.redirect(
              withQuery({
                base: `${origin}${OAuthConsentPath}`,
                query: { request: started.requestId },
              })
            ).pipe(
              HttpServerResponse.setCookie(
                RequestCookie,
                started.browserBinding,
                { ...RequestCookieOptions, maxAge: "10 minutes" }
              )
            );
          }
          const login = yield* logins.start({
            codeChallenge: "",
            redirectUri: `${OAuthLoginPrefix}${started.requestId}`,
          });
          return yield* HttpServerResponse.redirect(
            gitHubAuthorizeUrl({
              clientId: gitHubApp.value.clientId,
              request,
              state: login.state,
            })
          ).pipe(
            HttpServerResponse.setCookie(
              RequestCookie,
              started.browserBinding,
              { ...RequestCookieOptions, maxAge: "10 minutes" }
            ),
            Effect.flatMap(
              HttpServerResponse.setCookie(LoginCookie, login.browserBinding, {
                ...LoginCookieOptions,
                maxAge: "10 minutes",
              })
            )
          );
        }).pipe(Effect.orDie),
      consent: ({ query, request }) =>
        Effect.gen(function* () {
          const browserBinding = request.cookies[RequestCookie];
          const view =
            query.request === undefined || browserBinding === undefined
              ? Option.none()
              : yield* store.consent({
                  requestId: query.request,
                  browserBinding,
                });
          if (Option.isNone(view)) {
            return messagePage({
              title: "This approval expired",
              message:
                "It expired or was opened in another browser. Start connecting again from the app.",
              status: 400,
            });
          }
          return consentPage({
            requestId: view.value.request.id,
            csrf: view.value.csrf,
            clientName: view.value.client.clientName,
            clientId: view.value.client.clientId,
            redirectUri: view.value.request.redirectUri,
            defaultScope: view.value.request.requestedScope,
          });
        }).pipe(Effect.orDie),
      decide: ({ payload, request }) =>
        Effect.gen(function* () {
          const origin = originOf(request);
          const requestOrigin = request.headers.origin;
          const browserBinding = request.cookies[RequestCookie];
          if (
            (requestOrigin !== undefined && requestOrigin !== origin) ||
            browserBinding === undefined
          ) {
            return messagePage({
              title: "Not allowed",
              message:
                "This approval must be submitted from the approval page in the same browser.",
              status: 403,
            });
          }
          const scope: ConnectionScope =
            payload.scope === "read" ? "read" : "agent";
          const decision = yield* store.decide({
            requestId: payload.request,
            browserBinding,
            csrf: payload.csrf,
            approve: payload.decision === "approve",
            scope,
            issuer: origin,
          });
          if (decision._tag === "Refused") {
            return messagePage({
              title: "Not approved",
              message: decision.message,
              status: 400,
            });
          }
          return yield* HttpServerResponse.redirect(decision.location, {
            status: 303,
          }).pipe(
            HttpServerResponse.expireCookie(RequestCookie, RequestCookieOptions)
          );
        }).pipe(Effect.orDie),
      token: ({ payload, request }) =>
        store
          .token({
            request: payload,
            resource: mcpResourceOf(originOf(request)),
          })
          .pipe(
            Effect.map((response) =>
              HttpServerResponse.jsonUnsafe(
                {
                  access_token: response.access_token,
                  token_type: response.token_type,
                  expires_in: response.expires_in,
                  refresh_token: response.refresh_token,
                  scope: response.scope,
                },
                { headers: { "cache-control": "no-store", pragma: "no-cache" } }
              )
            ),
            Effect.catchTag("SqlError", Effect.die)
          ),
    });
  })
);

export const ConnectionsHandlers = HttpApiBuilder.group(
  MaiHttpApi,
  "connections",
  Effect.fn(function* (handlers) {
    const store = yield* OAuthStore;
    return handlers.handleAll({
      listConnections: () => store.listConnections.pipe(Effect.orDie),
      revokeConnection: ({ params }) =>
        store
          .revokeConnection(params.id)
          .pipe(Effect.catchTag("SqlError", Effect.die)),
    });
  })
);
