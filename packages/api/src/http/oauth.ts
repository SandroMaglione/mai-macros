import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { RateLimited } from "../errors.ts";
import { RequiredScope } from "../scopes.ts";
import { HttpAuthentication, SessionOnly } from "./authentication.ts";

export const McpPath = "/mcp";

export const ProtectedResourceMetadataPath =
  "/.well-known/oauth-protected-resource";

export const McpProtectedResourceMetadataPath = `${ProtectedResourceMetadataPath}${McpPath}`;

export const AuthorizationServerMetadataPath =
  "/.well-known/oauth-authorization-server";

export const McpAuthorizationServerMetadataPath = `${AuthorizationServerMetadataPath}${McpPath}`;

export const OAuthAuthorizePath = "/oauth/authorize";

export const OAuthConsentPath = "/oauth/consent";

export const OAuthTokenPath = "/oauth/token";

export const OAuthRegisterPath = "/oauth/register";

export const ConnectionScope = Schema.Literals(["agent", "read"]).annotate({
  description:
    "What an approved MCP connection may do. agent: read, add entries, weights, tracker entries and foods, and change or undo only what the same connection wrote. read: read only. A connection is never given log or admin.",
});
export type ConnectionScope = typeof ConnectionScope.Type;

export const ConnectionId = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{20}$/)
)
  .pipe(Schema.brand("ConnectionId"))
  .annotate({
    description:
      "One approved MCP client. Its tokens rotate, but the connection keeps this id, and the activity log names it as the caller.",
  });
export type ConnectionId = typeof ConnectionId.Type;

export class ProtectedResourceMetadata extends Schema.Class<ProtectedResourceMetadata>(
  "ProtectedResourceMetadata"
)({
  resource: Schema.String,
  authorization_servers: Schema.Array(Schema.String),
  scopes_supported: Schema.Array(ConnectionScope),
  bearer_methods_supported: Schema.Array(Schema.Literal("header")),
  resource_name: Schema.String,
}) {}

export class AuthorizationServerMetadata extends Schema.Class<AuthorizationServerMetadata>(
  "AuthorizationServerMetadata"
)({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.String,
  response_types_supported: Schema.Array(Schema.Literal("code")),
  response_modes_supported: Schema.Array(Schema.Literal("query")),
  grant_types_supported: Schema.Array(
    Schema.Literals(["authorization_code", "refresh_token"])
  ),
  code_challenge_methods_supported: Schema.Array(Schema.Literal("S256")),
  token_endpoint_auth_methods_supported: Schema.Array(Schema.Literal("none")),
  scopes_supported: Schema.Array(ConnectionScope),
  client_id_metadata_document_supported: Schema.Boolean,
  authorization_response_iss_parameter_supported: Schema.Boolean,
}) {}

export const ClientRegistrationRequest = Schema.Struct({
  redirect_uris: Schema.optional(Schema.Array(Schema.String)),
  client_name: Schema.optional(Schema.String),
  token_endpoint_auth_method: Schema.optional(Schema.String),
  grant_types: Schema.optional(Schema.Array(Schema.String)),
  response_types: Schema.optional(Schema.Array(Schema.String)),
  scope: Schema.optional(Schema.String),
});
export type ClientRegistrationRequest = typeof ClientRegistrationRequest.Type;

export class ClientRegistration extends Schema.Class<ClientRegistration>(
  "ClientRegistration"
)({
  client_id: Schema.String,
  client_id_issued_at: Schema.Int,
  client_name: Schema.String,
  redirect_uris: Schema.Array(Schema.String),
  grant_types: Schema.Array(
    Schema.Literals(["authorization_code", "refresh_token"])
  ),
  response_types: Schema.Array(Schema.Literal("code")),
  token_endpoint_auth_method: Schema.Literal("none"),
}) {}

export const AuthorizeQuery = {
  response_type: Schema.optional(Schema.String),
  client_id: Schema.optional(Schema.String),
  redirect_uri: Schema.optional(Schema.String),
  code_challenge: Schema.optional(Schema.String),
  code_challenge_method: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  resource: Schema.optional(Schema.String),
};

export const ConsentDecision = Schema.Struct({
  request: Schema.String,
  csrf: Schema.String,
  decision: Schema.Literals(["approve", "deny"]),
  scope: Schema.optional(Schema.String),
  owner_code: Schema.optional(Schema.String.check(Schema.isMaxLength(256))),
});
export type ConsentDecision = typeof ConsentDecision.Type;

export const TokenRequest = Schema.Struct({
  grant_type: Schema.optional(Schema.String),
  code: Schema.optional(Schema.String),
  redirect_uri: Schema.optional(Schema.String),
  client_id: Schema.optional(Schema.String),
  code_verifier: Schema.optional(Schema.String),
  refresh_token: Schema.optional(Schema.String),
  resource: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
});
export type TokenRequest = typeof TokenRequest.Type;

export class TokenResponse extends Schema.Class<TokenResponse>("TokenResponse")(
  {
    access_token: Schema.String,
    token_type: Schema.Literal("Bearer"),
    expires_in: Schema.Int,
    refresh_token: Schema.String,
    scope: ConnectionScope,
  }
) {}

const OAuthErrorFields = {
  error: Schema.String.annotate({
    description:
      "The OAuth error code, such as invalid_grant or invalid_client_metadata.",
  }),
  error_description: Schema.String,
};

export class OAuthBadRequest extends Schema.TaggedError<OAuthBadRequest>()(
  "OAuthBadRequest",
  OAuthErrorFields,
  { httpApiStatus: 400 }
) {}

export class OAuthTooManyRegistrations extends Schema.TaggedError<OAuthTooManyRegistrations>()(
  "OAuthTooManyRegistrations",
  OAuthErrorFields,
  { httpApiStatus: 429 }
) {}

export class ConnectionSummary extends Schema.Class<ConnectionSummary>(
  "ConnectionSummary"
)({
  id: ConnectionId,
  clientId: Schema.String,
  clientName: Schema.String.annotate({
    description:
      "The name the client gave when it registered. It is the client's own claim.",
  }),
  redirectHost: Schema.String.annotate({
    description:
      "Where the client received the authorization code: the host of an https or loopback redirect URI, or the scheme, such as cursor:, of an app's own redirect URI.",
  }),
  scope: ConnectionScope,
  createdAt: Schema.Int,
  lastUsedAt: Schema.NullOr(Schema.Int),
}) {}

export class ConnectionNotFound extends Schema.TaggedError<ConnectionNotFound>()(
  "ConnectionNotFound",
  { message: Schema.String },
  { httpApiStatus: 404 }
) {}

export class OAuthApi extends HttpApiGroup.make("oauth").add(
  HttpApiEndpoint.get("protectedResource", ProtectedResourceMetadataPath, {
    success: ProtectedResourceMetadata,
    error: [RateLimited],
  }),
  HttpApiEndpoint.get(
    "mcpProtectedResource",
    McpProtectedResourceMetadataPath,
    { success: ProtectedResourceMetadata, error: [RateLimited] }
  ),
  HttpApiEndpoint.get("authorizationServer", AuthorizationServerMetadataPath, {
    success: AuthorizationServerMetadata,
    error: [RateLimited],
  }),
  HttpApiEndpoint.get(
    "mcpAuthorizationServer",
    McpAuthorizationServerMetadataPath,
    { success: AuthorizationServerMetadata, error: [RateLimited] }
  ),
  HttpApiEndpoint.post("register", OAuthRegisterPath, {
    payload: ClientRegistrationRequest,
    success: ClientRegistration.pipe(HttpApiSchema.status(201)),
    error: [OAuthBadRequest, OAuthTooManyRegistrations, RateLimited],
  }),
  HttpApiEndpoint.get("authorize", OAuthAuthorizePath, {
    query: AuthorizeQuery,
    error: [RateLimited],
  }),
  HttpApiEndpoint.get("consent", OAuthConsentPath, {
    query: { request: Schema.optional(Schema.String) },
    error: [RateLimited],
  }),
  HttpApiEndpoint.post("decide", OAuthConsentPath, {
    payload: ConsentDecision.pipe(HttpApiSchema.asFormUrlEncoded()),
    error: [RateLimited],
  }),
  HttpApiEndpoint.post("token", OAuthTokenPath, {
    payload: TokenRequest.pipe(HttpApiSchema.asFormUrlEncoded()),
    success: TokenResponse,
    error: [OAuthBadRequest, RateLimited],
  })
) {}

export class ConnectionsApi extends HttpApiGroup.make("connections")
  .add(
    HttpApiEndpoint.get("listConnections", "/owner/connections", {
      success: Schema.Array(ConnectionSummary),
    })
      .annotate(RequiredScope, "admin")
      .annotate(SessionOnly, true),
    HttpApiEndpoint.delete("revokeConnection", "/owner/connections/:id", {
      params: { id: ConnectionId },
      success: HttpApiSchema.NoContent,
      error: [ConnectionNotFound],
    })
      .annotate(RequiredScope, "admin")
      .annotate(SessionOnly, true)
  )
  .middleware(HttpAuthentication) {}
