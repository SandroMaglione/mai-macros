import { describe, expect, it } from "@effect/vitest";
import {
  AuthorizationServerMetadata,
  ClientRegistration,
  ConnectionSummary,
  ProtectedResourceMetadata,
  TokenResponse,
} from "@mai/api/http/oauth";
import { LoggedMeal } from "@mai/api/mcp/tools";
import { ActivityLog } from "@mai/api/services/activity-log";
import { Foods } from "@mai/nutrition/services/foods";
import { Effect, Schema } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import type { Response as MiniflareResponse } from "miniflare";

import { AuthFailureLimit } from "../src/services/auth-failures.ts";
import { createFood, setupPlan } from "./data.ts";
import {
  BaseUrl,
  TestOwnerCode,
  TestServer,
  devLogin,
  ownerObject,
  remoteServicesFor,
  requestJson,
  responseBody,
} from "./harness.ts";
import {
  callTool,
  decodeStructured,
  mcpClientFor,
  toolNames,
} from "./mcp-client.ts";

const Server = TestServer.layer({
  stage: "test",
  devLogin: true,
});

const ClaudeCallback = "https://claude.ai/api/mcp/auth_callback";
const ChatGptCallback =
  "https://chatgpt.com/connector/oauth/invented-callback-id-0123";
const ChatGptLegacyCallback =
  "https://chatgpt.com/connector_platform_oauth_redirect";
const CursorCallback = "cursor://anysphere.cursor-retrieval/oauth/mai/callback";
const VsCodeCallback = "vscode://vscode.github-authentication/did-authenticate";
const McpResource = `${BaseUrl}/mcp`;
const CodeVerifier =
  "an-invented-pkce-verifier-for-the-oauth-tests-0123456789-abcdef";

const OAuthError = Schema.Struct({
  error: Schema.String,
  error_description: Schema.String,
});

const _codeChallenge = (verifier: string) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const hash = yield* digest.digest(
      Digest.sha256,
      new TextEncoder().encode(verifier)
    );
    return Base64Url.encode(hash);
  }).pipe(Effect.provide(Digest.layerWebCrypto));

const _location = (response: MiniflareResponse) =>
  new URL(response.headers.get("location") ?? "", BaseUrl);

const _get = (options: {
  readonly path: string;
  readonly headers?: Record<string, string>;
}) =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    return yield* server.request({
      path: options.path,
      method: "GET",
      headers: options.headers ?? {},
      body: null,
    });
  });

const _postForm = (options: {
  readonly path: string;
  readonly fields: Record<string, string>;
  readonly headers?: Record<string, string>;
}) =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    return yield* server.request({
      path: options.path,
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...options.headers,
      },
      body: new URLSearchParams(options.fields).toString(),
    });
  });

const _register = (options: {
  readonly redirectUris: readonly string[];
  readonly name?: string;
}) =>
  requestJson({
    path: "/oauth/register",
    method: "POST",
    token: null,
    body: {
      redirect_uris: options.redirectUris,
      client_name: options.name ?? "Claude",
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });

const _registered = (redirectUris: readonly string[]) =>
  _register({ redirectUris }).pipe(
    Effect.tap((response) =>
      Effect.sync(() => expect(response.status).toBe(201))
    ),
    Effect.flatMap(responseBody(ClientRegistration))
  );

const _authorizePath = (query: Record<string, string>) =>
  `/oauth/authorize?${new URLSearchParams(query).toString()}`;

const _authorizeQuery = (options: {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
}) => ({
  response_type: "code",
  client_id: options.clientId,
  redirect_uri: options.redirectUri,
  code_challenge: options.challenge,
  code_challenge_method: "S256",
  state: "invented-state-123",
  scope: "agent",
  resource: McpResource,
});

const _csrfOf = (html: string) =>
  /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";

const _consentPage = (options: {
  readonly clientId: string;
  readonly redirectUri: string;
}) =>
  Effect.gen(function* () {
    const challenge = yield* _codeChallenge(CodeVerifier);
    const authorize = yield* _get({
      path: _authorizePath(_authorizeQuery({ ...options, challenge })),
    });
    expect(authorize.status).toBe(302);
    const consentUrl = _location(authorize);
    expect(consentUrl.pathname).toBe("/oauth/consent");
    const requestCookie =
      authorize.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0] ?? "")
        .find((cookie) => cookie.startsWith("__Host-mai-oauth=")) ?? "";
    expect(requestCookie).not.toBe("");
    const consent = yield* _get({
      path: `${consentUrl.pathname}${consentUrl.search}`,
      headers: { cookie: requestCookie },
    });
    const html = yield* Effect.promise(() => consent.text());
    return {
      consent,
      html,
      requestCookie,
      requestId: consentUrl.searchParams.get("request") ?? "",
      csrf: _csrfOf(html),
    };
  });

const _decide = (options: {
  readonly requestCookie: string;
  readonly requestId: string;
  readonly csrf: string;
  readonly decision?: "approve" | "deny";
  readonly scope?: "agent" | "read";
  readonly origin?: string;
  readonly ownerCode?: string | null;
}) =>
  _postForm({
    path: "/oauth/consent",
    headers: {
      cookie: options.requestCookie,
      origin: options.origin ?? BaseUrl,
    },
    fields: {
      request: options.requestId,
      csrf: options.csrf,
      decision: options.decision ?? "approve",
      scope: options.scope ?? "agent",
      ...(options.ownerCode === null
        ? {}
        : { owner_code: options.ownerCode ?? TestOwnerCode }),
    },
  });

const _exchange = (options: {
  readonly code: string;
  readonly clientId: string;
  readonly redirectUri?: string;
  readonly verifier?: string;
  readonly resource?: string;
}) =>
  _postForm({
    path: "/oauth/token",
    fields: {
      grant_type: "authorization_code",
      code: options.code,
      client_id: options.clientId,
      redirect_uri: options.redirectUri ?? ClaudeCallback,
      code_verifier: options.verifier ?? CodeVerifier,
      resource: options.resource ?? McpResource,
    },
  });

const _refresh = (options: {
  readonly refreshToken: string;
  readonly clientId: string;
}) =>
  _postForm({
    path: "/oauth/token",
    fields: {
      grant_type: "refresh_token",
      refresh_token: options.refreshToken,
      client_id: options.clientId,
      resource: McpResource,
    },
  });

const _approvedCode = (options: {
  readonly clientId: string;
  readonly redirectUri?: string;
  readonly scope?: "agent" | "read";
}) =>
  Effect.gen(function* () {
    const page = yield* _consentPage({
      clientId: options.clientId,
      redirectUri: options.redirectUri ?? ClaudeCallback,
    });
    const decided = yield* _decide({
      ...page,
      ...(options.scope === undefined ? {} : { scope: options.scope }),
    });
    expect(decided.status).toBe(303);
    return _location(decided).searchParams.get("code") ?? "";
  });

const _connect = (options: {
  readonly clientId: string;
  readonly scope?: "agent" | "read";
}) =>
  _approvedCode(options).pipe(
    Effect.flatMap((code) => _exchange({ code, clientId: options.clientId })),
    Effect.flatMap(responseBody(TokenResponse))
  );

const _oauthError = (response: MiniflareResponse) =>
  responseBody(OAuthError)(response).pipe(Effect.map((body) => body.error));

const _mcpStatus = (token: string) =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    const response = yield* server.request({
      path: "/mcp",
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"status-probe","version":"1.0.0"}}}',
    });
    return response.status;
  });

describe("oauth for MCP clients", () => {
  it.effect(
    "discovers, registers, consents, exchanges, calls a tool, refreshes and revokes",
    () =>
      Effect.gen(function* () {
        const owner = yield* ownerObject;
        yield* owner.setNow(Date.parse("2026-12-10T12:00:00Z"));
        const session = yield* devLogin;
        const remote = remoteServicesFor(session);
        yield* setupPlan.pipe(Effect.provide(remote));
        const oats = yield* createFood({
          name: "Rolled oats",
          energyKcal: "370",
        }).pipe(Effect.provide(remote));

        const challengeResponse = yield* _mcpStatus("not-a-mai-token");
        expect(challengeResponse).toBe(401);
        const unauthenticated = yield* requestJson({
          path: "/mcp",
          method: "POST",
          token: null,
          body: {},
        });
        const header = unauthenticated.headers.get("www-authenticate") ?? "";
        const metadataUrl = new URL(
          /resource_metadata="([^"]+)"/.exec(header)?.[1] ?? ""
        );
        const resource = yield* _get({ path: metadataUrl.pathname }).pipe(
          Effect.flatMap(responseBody(ProtectedResourceMetadata))
        );
        expect(resource.resource).toBe(McpResource);
        expect(resource.authorization_servers).toEqual([BaseUrl]);
        const rootResource = yield* _get({
          path: "/.well-known/oauth-protected-resource",
        }).pipe(Effect.flatMap(responseBody(ProtectedResourceMetadata)));
        expect(rootResource.resource).toBe(McpResource);
        const server = yield* _get({
          path: "/.well-known/oauth-authorization-server",
        }).pipe(Effect.flatMap(responseBody(AuthorizationServerMetadata)));
        expect(server).toMatchObject({
          issuer: BaseUrl,
          authorization_endpoint: `${BaseUrl}/oauth/authorize`,
          token_endpoint: `${BaseUrl}/oauth/token`,
          registration_endpoint: `${BaseUrl}/oauth/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
          scopes_supported: ["agent", "read"],
          authorization_response_iss_parameter_supported: true,
        });
        const suffixedServer = yield* _get({
          path: "/.well-known/oauth-authorization-server/mcp",
        }).pipe(Effect.flatMap(responseBody(AuthorizationServerMetadata)));
        expect(suffixedServer).toEqual(server);

        const client = yield* _registered([ClaudeCallback]);
        expect(client.client_id).toMatch(/^mai_client_/);

        const page = yield* _consentPage({
          clientId: client.client_id,
          redirectUri: ClaudeCallback,
        });
        expect(page.consent.status).toBe(200);
        expect(page.consent.headers.get("x-frame-options")).toBe("DENY");
        expect(page.consent.headers.get("content-security-policy")).toMatch(
          /frame-ancestors 'none'/
        );
        expect(page.consent.headers.get("cache-control")).toMatch(/no-store/);
        expect(page.html).toMatch(/Claude/);
        expect(page.html).toMatch(/claude\.ai/);
        expect(page.html).not.toMatch(/value="log"|value="admin"/);
        expect(page.html).toMatch(
          /<input type="password" name="owner_code" autocomplete="off"/
        );
        expect(page.csrf).not.toBe("");

        const decided = yield* _decide(page);
        expect(decided.status).toBe(303);
        const redirect = _location(decided);
        expect(`${redirect.origin}${redirect.pathname}`).toBe(ClaudeCallback);
        expect(redirect.searchParams.get("state")).toBe("invented-state-123");
        expect(redirect.searchParams.get("iss")).toBe(BaseUrl);
        const code = redirect.searchParams.get("code") ?? "";

        const exchanged = yield* _exchange({
          code,
          clientId: client.client_id,
        });
        expect(exchanged.status).toBe(200);
        expect(exchanged.headers.get("cache-control")).toBe("no-store");
        const tokens = yield* responseBody(TokenResponse)(exchanged);
        expect(tokens).toMatchObject({
          token_type: "Bearer",
          expires_in: 3600,
          scope: "agent",
        });
        expect(tokens.access_token).toMatch(/^mai_/);
        expect(tokens.refresh_token).toMatch(/^mai_refresh_/);

        const logged = yield* Effect.gen(function* () {
          const names = yield* toolNames;
          expect(names).toContain("log_meal");
          return yield* callTool({
            name: "log_meal",
            arguments: {
              meal: "Lunch",
              entries: [
                {
                  kind: "catalog",
                  foodId: oats.id,
                  grams: 55,
                  amountAccuracy: "measured",
                },
              ],
              idempotencyKey: "oauth-meal-0001",
            },
          }).pipe(Effect.flatMap(decodeStructured(LoggedMeal)));
        }).pipe(Effect.provide(mcpClientFor({ token: tokens.access_token })));
        expect(logged.recorded[0]?.amount).toBe("55 g");

        const history = yield* Effect.gen(function* () {
          const activity = yield* ActivityLog;
          return yield* activity.list({ input: { limit: 5 } });
        }).pipe(Effect.provide(remote));
        expect(history.entries[0]?.actor).toMatchObject({
          _tag: "Token",
          name: "Claude",
          scope: "agent",
        });

        const onHttpApi = yield* requestJson({
          path: "/owner/me",
          method: "GET",
          token: tokens.access_token,
          body: null,
        });
        expect(onHttpApi.status).toBe(401);
        const onRpc = yield* Effect.gen(function* () {
          const foods = yield* Foods;
          return yield* foods.list();
        }).pipe(
          Effect.provide(remoteServicesFor(tokens.access_token)),
          Effect.flip
        );
        expect(String(onRpc)).toMatch(/NutritionStoreError/);
        const sessionStillWorks = yield* requestJson({
          path: "/owner/me",
          method: "GET",
          token: session,
          body: null,
        });
        expect(sessionStillWorks.status).toBe(200);

        const connections = yield* requestJson({
          path: "/owner/connections",
          method: "GET",
          token: session,
          body: null,
        }).pipe(Effect.flatMap(responseBody(Schema.Array(ConnectionSummary))));
        expect(connections).toHaveLength(1);
        expect(connections[0]).toMatchObject({
          clientId: client.client_id,
          clientName: "Claude",
          redirectHost: "claude.ai",
          scope: "agent",
        });
        expect(connections[0]?.lastUsedAt).not.toBeNull();

        const refreshed = yield* _refresh({
          refreshToken: tokens.refresh_token,
          clientId: client.client_id,
        }).pipe(Effect.flatMap(responseBody(TokenResponse)));
        expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);
        expect(yield* _mcpStatus(refreshed.access_token)).toBe(200);

        const reused = yield* _refresh({
          refreshToken: tokens.refresh_token,
          clientId: client.client_id,
        });
        expect(reused.status).toBe(400);
        expect(yield* _oauthError(reused)).toBe("invalid_grant");
        expect(yield* _mcpStatus(refreshed.access_token)).toBe(401);
        expect(yield* _mcpStatus(tokens.access_token)).toBe(401);
        const afterReuse = yield* _refresh({
          refreshToken: refreshed.refresh_token,
          clientId: client.client_id,
        });
        expect(afterReuse.status).toBe(400);

        const second = yield* _connect({ clientId: client.client_id });
        expect(yield* _mcpStatus(second.access_token)).toBe(200);
        const listed = yield* requestJson({
          path: "/owner/connections",
          method: "GET",
          token: session,
          body: null,
        }).pipe(Effect.flatMap(responseBody(Schema.Array(ConnectionSummary))));
        expect(listed).toHaveLength(1);
        const revoked = yield* requestJson({
          path: `/owner/connections/${listed[0]?.id ?? ""}`,
          method: "DELETE",
          token: session,
          body: null,
        });
        expect(revoked.status).toBeLessThan(300);
        expect(yield* _mcpStatus(second.access_token)).toBe(401);
        const refreshRevoked = yield* _refresh({
          refreshToken: second.refresh_token,
          clientId: client.client_id,
        });
        expect(refreshRevoked.status).toBe(400);
        const agentCannotList = yield* requestJson({
          path: "/owner/connections",
          method: "GET",
          token: second.access_token,
          body: null,
        });
        expect(agentCannotList.status).toBe(401);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("gives a read connection only the read tools", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const tokens = yield* _connect({
        clientId: client.client_id,
        scope: "read",
      });
      expect(tokens.scope).toBe("read");
      const names = yield* toolNames.pipe(
        Effect.provide(mcpClientFor({ token: tokens.access_token }))
      );
      expect(names).toContain("get_day");
      expect(names).not.toContain("log_meal");
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "accepts a loopback redirect on any port and denies on request",
    () =>
      Effect.gen(function* () {
        const client = yield* _registered(["http://127.0.0.1:33418/callback"]);
        const page = yield* _consentPage({
          clientId: client.client_id,
          redirectUri: "http://127.0.0.1:50123/callback",
        });
        expect(page.consent.status).toBe(200);
        const denied = yield* _decide({
          ...page,
          decision: "deny",
          ownerCode: null,
        });
        expect(denied.status).toBe(303);
        const redirect = _location(denied);
        expect(redirect.host).toBe("127.0.0.1:50123");
        expect(redirect.searchParams.get("error")).toBe("access_denied");
        expect(redirect.searchParams.get("iss")).toBe(BaseUrl);
        expect(redirect.searchParams.get("code")).toBeNull();
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("registers the redirect URIs of any MCP client", () =>
    Effect.gen(function* () {
      const accepted = yield* Effect.forEach(
        [
          [ChatGptCallback, ChatGptLegacyCallback],
          [CursorCallback],
          [
            VsCodeCallback,
            "http://127.0.0.1:33418",
            "https://vscode.dev/redirect",
          ],
          ["com.example.mcp-client:/oauth2redirect"],
          ["http://localhost:6274/oauth/callback", "http://[::1]:8080/cb"],
        ],
        (redirectUris) =>
          _register({ redirectUris }).pipe(
            Effect.map((response) => response.status)
          )
      );
      expect(accepted).toEqual([201, 201, 201, 201, 201]);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "refuses redirect URIs a browser runs itself or that hide where they go",
    () =>
      Effect.gen(function* () {
        const refused = yield* Effect.forEach(
          [
            "javascript:alert(1)",
            "JavaScript://claude.ai/%0aalert(1)",
            "data:text/html,hello",
            "file:///etc/passwd",
            "vbscript:msgbox",
            "http://example.com/callback",
            "http://localhost.example.com/callback",
            "https://claude.ai/api/mcp/auth_callback#fragment",
            "https://claude.ai/api/mcp/auth_callback#",
            "https://user:secret@claude.ai/callback",
            "https://claude.ai@attacker.example/callback",
            "http://user@127.0.0.1:3000/callback",
            "cursor://anysphere.cursor-retrieval/callback#x",
            "https://claude.ai/a b",
            "not a uri",
            "cursor:",
          ],
          (uri) =>
            _register({ redirectUris: [uri] }).pipe(
              Effect.flatMap((response) =>
                _oauthError(response).pipe(
                  Effect.map((error) => ({
                    uri,
                    status: response.status,
                    error,
                  }))
                )
              )
            )
        );
        refused.forEach((result) =>
          expect(result).toEqual({
            uri: result.uri,
            status: 400,
            error: "invalid_redirect_uri",
          })
        );
        const tooMany = yield* _register({
          redirectUris: Array.from(
            { length: 6 },
            (_, index) => `https://chatgpt.com/connector/oauth/cb-${index}`
          ),
        });
        expect(tooMany.status).toBe(400);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "connects an https client and names its host on the consent page",
    () =>
      Effect.gen(function* () {
        const client = yield* _registered([ChatGptCallback]);
        const page = yield* _consentPage({
          clientId: client.client_id,
          redirectUri: ChatGptCallback,
        });
        expect(page.consent.status).toBe(200);
        const policy =
          page.consent.headers.get("content-security-policy") ?? "";
        expect(policy).toMatch(/form-action 'self' https:\/\/chatgpt\.com;/);
        expect(policy).toMatch(/frame-ancestors 'none'/);
        expect(page.consent.headers.get("referrer-policy")).toBe("no-referrer");
        expect(page.html).toMatch(
          /access goes to the website<\/p>\n<p class="target">chatgpt\.com<\/p>/
        );
        expect(page.html).toContain(ChatGptCallback);
        expect(page.html).toMatch(/That name is the app's own claim/);

        const decided = yield* _decide(page);
        expect(decided.status).toBe(303);
        const redirect = _location(decided);
        expect(`${redirect.origin}${redirect.pathname}`).toBe(ChatGptCallback);
        expect(redirect.searchParams.get("iss")).toBe(BaseUrl);
        expect(redirect.searchParams.get("state")).toBe("invented-state-123");
        const tokens = yield* _exchange({
          code: redirect.searchParams.get("code") ?? "",
          clientId: client.client_id,
          redirectUri: ChatGptCallback,
        }).pipe(Effect.flatMap(responseBody(TokenResponse)));
        expect(yield* _mcpStatus(tokens.access_token)).toBe(200);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "connects an app with its own scheme and names the scheme on the consent page",
    () =>
      Effect.gen(function* () {
        const session = yield* devLogin;
        const client = yield* _registered([CursorCallback]);
        const page = yield* _consentPage({
          clientId: client.client_id,
          redirectUri: CursorCallback,
        });
        expect(page.consent.status).toBe(200);
        expect(page.consent.headers.get("content-security-policy")).toMatch(
          /form-action 'self' cursor:;/
        );
        expect(page.html).toMatch(
          /opens links starting with<\/p>\n<p class="target">cursor:<\/p>/
        );

        const decided = yield* _decide(page);
        expect(decided.status).toBe(303);
        const location = decided.headers.get("location") ?? "";
        expect(location.startsWith(`${CursorCallback}?`)).toBe(true);
        const redirect = new URL(location);
        expect(redirect.searchParams.get("iss")).toBe(BaseUrl);
        const tokens = yield* _exchange({
          code: redirect.searchParams.get("code") ?? "",
          clientId: client.client_id,
          redirectUri: CursorCallback,
        }).pipe(Effect.flatMap(responseBody(TokenResponse)));
        expect(yield* _mcpStatus(tokens.access_token)).toBe(200);

        const connections = yield* requestJson({
          path: "/owner/connections",
          method: "GET",
          token: session,
          body: null,
        }).pipe(Effect.flatMap(responseBody(Schema.Array(ConnectionSummary))));
        expect(
          connections.map((connection) => connection.redirectHost)
        ).toEqual(["cursor:"]);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("refuses clients and requests that do not follow the rules", () =>
    Effect.gen(function* () {
      const notAllowed = yield* _register({
        redirectUris: ["http://attacker.example/callback"],
      });
      expect(notAllowed.status).toBe(400);
      expect(yield* _oauthError(notAllowed)).toBe("invalid_redirect_uri");

      const client = yield* _registered([ClaudeCallback]);
      const challenge = yield* _codeChallenge(CodeVerifier);
      const query = _authorizeQuery({
        clientId: client.client_id,
        redirectUri: ClaudeCallback,
        challenge,
      });

      const wrongRedirect = yield* _get({
        path: _authorizePath({
          ...query,
          redirect_uri: "https://claude.ai/api/mcp/other_callback",
        }),
      });
      expect(wrongRedirect.status).toBe(400);
      expect(wrongRedirect.headers.get("location")).toBeNull();

      const noPkce = yield* _get({
        path: _authorizePath({
          response_type: "code",
          client_id: client.client_id,
          redirect_uri: ClaudeCallback,
          state: "invented-state-123",
        }),
      });
      expect(noPkce.status).toBe(302);
      expect(_location(noPkce).searchParams.get("error")).toBe(
        "invalid_request"
      );
      expect(_location(noPkce).searchParams.get("state")).toBe(
        "invented-state-123"
      );
      expect(_location(noPkce).searchParams.get("iss")).toBe(BaseUrl);
      const plainPkce = yield* _get({
        path: _authorizePath({ ...query, code_challenge_method: "plain" }),
      });
      expect(_location(plainPkce).searchParams.get("error")).toBe(
        "invalid_request"
      );

      const wrongResource = yield* _get({
        path: _authorizePath({
          ...query,
          resource: "https://other.example/mcp",
        }),
      });
      expect(_location(wrongResource).searchParams.get("error")).toBe(
        "invalid_target"
      );
      expect(_location(wrongResource).searchParams.get("iss")).toBe(BaseUrl);

      const page = yield* _consentPage({
        clientId: client.client_id,
        redirectUri: ClaudeCallback,
      });
      const missingCsrf = yield* _postForm({
        path: "/oauth/consent",
        headers: { cookie: page.requestCookie, origin: BaseUrl },
        fields: { request: page.requestId, decision: "approve" },
      });
      expect(missingCsrf.status).toBe(400);
      expect(missingCsrf.headers.get("location")).toBeNull();
      const wrongCsrf = yield* _decide({ ...page, csrf: "forged-csrf-value" });
      expect(wrongCsrf.status).toBe(400);
      expect(wrongCsrf.headers.get("location")).toBeNull();
      const crossSite = yield* _decide({
        ...page,
        origin: "https://attacker.example",
      });
      expect(crossSite.status).toBe(403);
      const otherBrowser = yield* _decide({
        ...page,
        requestCookie: "__Host-mai-oauth=another-browser",
      });
      expect(otherBrowser.status).toBe(400);
      expect(otherBrowser.headers.get("location")).toBeNull();

      const approved = yield* _decide(page);
      const code = _location(approved).searchParams.get("code") ?? "";
      const replayedApproval = yield* _decide(page);
      expect(replayedApproval.status).toBe(400);

      const badVerifier = yield* _exchange({
        code,
        clientId: client.client_id,
        verifier: "an-invented-but-wrong-pkce-verifier-0123456789-abcdefghij",
      });
      expect(yield* _oauthError(badVerifier)).toBe("invalid_grant");

      const code2 = yield* _approvedCode({ clientId: client.client_id });
      const otherRedirect = yield* _exchange({
        code: code2,
        clientId: client.client_id,
        redirectUri: "http://localhost:3000/callback",
      });
      expect(yield* _oauthError(otherRedirect)).toBe("invalid_grant");

      const code3 = yield* _approvedCode({ clientId: client.client_id });
      const otherResource = yield* _exchange({
        code: code3,
        clientId: client.client_id,
        resource: "https://other.example/mcp",
      });
      expect(yield* _oauthError(otherResource)).toBe("invalid_target");

      const code4 = yield* _approvedCode({ clientId: client.client_id });
      const first = yield* _exchange({
        code: code4,
        clientId: client.client_id,
      }).pipe(Effect.flatMap(responseBody(TokenResponse)));
      expect(yield* _mcpStatus(first.access_token)).toBe(200);
      const replayed = yield* _exchange({
        code: code4,
        clientId: client.client_id,
      });
      expect(replayed.status).toBe(400);
      expect(yield* _oauthError(replayed)).toBe("invalid_grant");
      expect(yield* _mcpStatus(first.access_token)).toBe(401);

      const other = yield* _registered([ClaudeCallback]);
      const code5 = yield* _approvedCode({ clientId: client.client_id });
      const otherClient = yield* _exchange({
        code: code5,
        clientId: other.client_id,
      });
      expect(yield* _oauthError(otherClient)).toBe("invalid_grant");

      const owner = yield* ownerObject;
      const code6 = yield* _approvedCode({ clientId: client.client_id });
      yield* owner.setNow(Date.now() + 3 * 60 * 1000);
      const expired = yield* _exchange({
        code: code6,
        clientId: client.client_id,
      });
      expect(yield* _oauthError(expired)).toBe("invalid_grant");
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "replaces the oldest waiting client when too many wait for approval",
    () =>
      Effect.gen(function* () {
        const first = yield* _registered([ClaudeCallback]);
        const statuses = yield* Effect.forEach(
          Array.from({ length: 20 }, (_, index) => index),
          () =>
            _register({ redirectUris: [ClaudeCallback] }).pipe(
              Effect.map((response) => response.status)
            )
        );
        expect(statuses.every((status) => status === 201)).toBe(true);
        const challenge = yield* _codeChallenge(CodeVerifier);
        const evicted = yield* _get({
          path: _authorizePath(
            _authorizeQuery({
              clientId: first.client_id,
              redirectUri: ClaudeCallback,
              challenge,
            })
          ),
        });
        expect(evicted.status).toBe(400);
        const latest = yield* _registered([ClaudeCallback]);
        const kept = yield* _get({
          path: _authorizePath(
            _authorizeQuery({
              clientId: latest.client_id,
              redirectUri: ClaudeCallback,
              challenge,
            })
          ),
        });
        expect(kept.status).toBe(302);
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("keeps a client the owner is approving while others register", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const page = yield* _consentPage({
        clientId: client.client_id,
        redirectUri: ClaudeCallback,
      });
      const statuses = yield* Effect.forEach(
        Array.from({ length: 25 }, (_, index) => index),
        () =>
          _register({ redirectUris: [ClaudeCallback] }).pipe(
            Effect.map((response) => response.status)
          )
      );
      expect(statuses.every((status) => status === 201)).toBe(true);
      const decided = yield* _decide(page);
      expect(decided.status).toBe(303);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("approves only with the owner code", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const page = yield* _consentPage({
        clientId: client.client_id,
        redirectUri: ClaudeCallback,
      });
      const missing = yield* _decide({ ...page, ownerCode: null });
      expect(missing.status).toBe(401);
      expect(missing.headers.get("location")).toBeNull();
      const missingHtml = yield* Effect.promise(() => missing.text());
      expect(missingHtml).toMatch(/The owner code is wrong/);
      const wrong = yield* _decide({
        ...page,
        csrf: _csrfOf(missingHtml),
        ownerCode: "7K3M-Q9XD-4HTP-W2RB-6NYC-8FGJ-5VZB",
      });
      expect(wrong.status).toBe(401);
      expect(wrong.headers.get("location")).toBeNull();
      expect(wrong.headers.get("content-security-policy")).toMatch(
        /frame-ancestors 'none'/
      );
      const wrongHtml = yield* Effect.promise(() => wrong.text());
      expect(wrongHtml).not.toContain("5VZB");
      const staleCsrf = yield* _decide({ ...page, csrf: _csrfOf(missingHtml) });
      expect(staleCsrf.status).toBe(400);
      expect(staleCsrf.headers.get("location")).toBeNull();
      const noCookie = yield* _decide({
        ...page,
        csrf: _csrfOf(wrongHtml),
        requestCookie: "__Host-mai-oauth=another-browser",
      });
      expect(noCookie.status).toBe(400);
      expect(noCookie.headers.get("location")).toBeNull();
      const approved = yield* _decide({
        ...page,
        csrf: _csrfOf(wrongHtml),
        ownerCode: TestOwnerCode.toLowerCase(),
      });
      expect(approved.status).toBe(303);
      const code = _location(approved).searchParams.get("code") ?? "";
      expect(code).not.toBe("");
      const tokens = yield* _exchange({
        code,
        clientId: client.client_id,
      }).pipe(Effect.flatMap(responseBody(TokenResponse)));
      expect(yield* _mcpStatus(tokens.access_token)).toBe(200);
    }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect(
    "counts wrong owner codes toward the failed-authentication block",
    () =>
      Effect.gen(function* () {
        const client = yield* _registered([ClaudeCallback]);
        const page = yield* _consentPage({
          clientId: client.client_id,
          redirectUri: ClaudeCallback,
        });
        const statuses = yield* Effect.forEach(
          Array.from({ length: AuthFailureLimit }, (_, index) => index),
          () =>
            _decide({ ...page, ownerCode: "wrong-owner-code" }).pipe(
              Effect.map((response) => response.status)
            )
        );
        expect(
          statuses.every((status) => status === 401 || status === 400)
        ).toBe(true);
        const blocked = yield* _decide(page);
        expect(blocked.status).toBe(429);
        expect(blocked.headers.get("location")).toBeNull();
      }).pipe(Effect.scoped, Effect.provide(Server))
  );

  it.effect("approves without a code on a development server without one", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const page = yield* _consentPage({
        clientId: client.client_id,
        redirectUri: ClaudeCallback,
      });
      expect(page.html).not.toMatch(/name="owner_code"/);
      const approved = yield* _decide({ ...page, ownerCode: null });
      expect(approved.status).toBe(303);
      expect(_location(approved).searchParams.get("code")).not.toBeNull();
    }).pipe(
      Effect.scoped,
      Effect.provide(
        TestServer.layer({ stage: "test", devLogin: true, ownerCodeHash: null })
      )
    )
  );

  it.effect("does not start an approval without an owner code configured", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const challenge = yield* _codeChallenge(CodeVerifier);
      const authorize = yield* _get({
        path: _authorizePath(
          _authorizeQuery({
            clientId: client.client_id,
            redirectUri: ClaudeCallback,
            challenge,
          })
        ),
      });
      expect(authorize.status).toBe(503);
      expect(authorize.headers.get("location")).toBeNull();
    }).pipe(
      Effect.scoped,
      Effect.provide(
        TestServer.layer({
          stage: "prod",
          devLogin: false,
          ownerCodeHash: null,
        })
      )
    )
  );

  it.effect("refuses an oversized state without redirecting", () =>
    Effect.gen(function* () {
      const client = yield* _registered([ClaudeCallback]);
      const challenge = yield* _codeChallenge(CodeVerifier);
      const refused = yield* _get({
        path: _authorizePath({
          ..._authorizeQuery({
            clientId: client.client_id,
            redirectUri: ClaudeCallback,
            challenge,
          }),
          state: "s".repeat(2049),
        }),
      });
      expect(refused.status).toBe(400);
      expect(refused.headers.get("location")).toBeNull();
    }).pipe(Effect.scoped, Effect.provide(Server))
  );
});
