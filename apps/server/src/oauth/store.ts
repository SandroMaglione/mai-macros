import { CredentialId } from "@mai/api/caller";
import {
  ClientRegistration,
  ConnectionId,
  ConnectionNotFound,
  ConnectionScope,
  ConnectionSummary,
  OAuthBadRequest,
  OAuthTooManyRegistrations,
  TokenResponse,
} from "@mai/api/http/oauth";
import type {
  ClientRegistrationRequest,
  TokenRequest,
} from "@mai/api/http/oauth";
import {
  Array,
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Result,
  Schema,
} from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { Credentials } from "../services/credentials.ts";
import { Secrets } from "../services/secrets.ts";
import { Sockets } from "../services/sockets.ts";
import { destinationLabel, redirectDestination } from "./redirect-uris.ts";

const RequestLifetimeMillis = 10 * 60 * 1000;
const CodeLifetimeMillis = 2 * 60 * 1000;
const RedeemedCodeRetentionMillis = 24 * 60 * 60 * 1000;
const RefreshLifetimeMillis = 90 * 24 * 60 * 60 * 1000;
const UnapprovedClientLifetimeMillis = 24 * 60 * 60 * 1000;
const MaxUnapprovedClients = 20;
const MaxRedirectUris = 5;
const MaxClientNameLength = 64;

const RedirectUris = Schema.fromJsonString(Schema.Array(Schema.String));

const ClientRow = Schema.Struct({
  clientId: Schema.String,
  clientName: Schema.String,
  redirectUris: RedirectUris,
});
export type OAuthClient = typeof ClientRow.Type;

const RequestRow = Schema.Struct({
  id: Schema.String,
  clientId: Schema.String,
  redirectUri: Schema.String,
  codeChallenge: Schema.String,
  state: Schema.NullOr(Schema.String),
  requestedScope: ConnectionScope,
  resource: Schema.String,
  browserHash: Schema.String,
  csrfHash: Schema.NullOr(Schema.String),
  createdAt: Schema.Int,
});
export type AuthorizationRequest = typeof RequestRow.Type;

const CodeRow = Schema.Struct({
  clientId: Schema.String,
  redirectUri: Schema.String,
  codeChallenge: Schema.String,
  scope: ConnectionScope,
  resource: Schema.String,
  createdAt: Schema.Int,
  redeemedAt: Schema.NullOr(Schema.Int),
  connectionId: Schema.NullOr(ConnectionId),
});

const ConnectionRow = Schema.Struct({
  id: ConnectionId,
  clientId: Schema.String,
  clientName: Schema.String,
  redirectUri: Schema.String,
  scope: ConnectionScope,
  createdAt: Schema.Int,
  revokedAt: Schema.NullOr(Schema.Int),
  lastUsedAt: Schema.NullOr(Schema.Int),
});
type ConnectionRow = typeof ConnectionRow.Type;

const RefreshRow = Schema.Struct({
  connectionId: ConnectionId,
  expiresAt: Schema.Int,
  usedAt: Schema.NullOr(Schema.Int),
});

const CountRow = Schema.Struct({ count: Schema.Int });

const _badRequest = (options: {
  readonly error: string;
  readonly description: string;
}) =>
  new OAuthBadRequest({
    error: options.error,
    error_description: options.description,
  });

const _invalidGrant = (description: string) =>
  _badRequest({ error: "invalid_grant", description });

export const parseRequestedScope = (scope: string | undefined) => {
  const requested = (scope ?? "").split(" ").filter((part) => part !== "");
  return requested.includes("read") && !requested.includes("agent")
    ? "read"
    : "agent";
};

export interface StartedAuthorization {
  readonly requestId: string;
  readonly browserBinding: string;
}

export interface ConsentView {
  readonly request: AuthorizationRequest;
  readonly client: OAuthClient;
  readonly csrf: string;
}

export type Decision =
  | { readonly _tag: "Redirect"; readonly location: string }
  | { readonly _tag: "Refused"; readonly message: string }
  | { readonly _tag: "OwnerCodeWrong"; readonly view: ConsentView };

const _redirect = (location: string): Decision => ({
  _tag: "Redirect",
  location,
});

export class OAuthStore extends Context.Service<
  OAuthStore,
  {
    readonly register: (
      request: ClientRegistrationRequest
    ) => Effect.Effect<
      ClientRegistration,
      OAuthBadRequest | OAuthTooManyRegistrations | SqlError
    >;
    readonly findClient: (
      clientId: string
    ) => Effect.Effect<Option.Option<OAuthClient>, SqlError>;
    readonly start: (options: {
      readonly clientId: string;
      readonly redirectUri: string;
      readonly codeChallenge: string;
      readonly state: string | null;
      readonly requestedScope: ConnectionScope;
      readonly resource: string;
    }) => Effect.Effect<StartedAuthorization, SqlError>;
    readonly consent: (options: {
      readonly requestId: string;
      readonly browserBinding: string;
    }) => Effect.Effect<Option.Option<ConsentView>, SqlError>;
    readonly decide: (options: {
      readonly requestId: string;
      readonly browserBinding: string;
      readonly csrf: string;
      readonly approve: boolean;
      readonly ownerVerified: boolean;
      readonly scope: ConnectionScope;
      readonly issuer: string;
    }) => Effect.Effect<Decision, SqlError>;
    readonly token: (options: {
      readonly request: TokenRequest;
      readonly resource: string;
    }) => Effect.Effect<TokenResponse, OAuthBadRequest | SqlError>;
    readonly listConnections: Effect.Effect<
      readonly ConnectionSummary[],
      SqlError
    >;
    readonly revokeConnection: (
      id: ConnectionId
    ) => Effect.Effect<void, ConnectionNotFound | SqlError>;
  }
>()("@mai/server/OAuthStore") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const secrets = yield* Secrets;
      const credentials = yield* Credentials;
      const sockets = yield* Sockets;

      const findClientRow = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: ClientRow,
        execute: (clientId) => sql`
          SELECT client_id AS clientId, client_name AS clientName,
            redirect_uris AS redirectUris
          FROM mai_server_oauth_clients WHERE client_id = ${clientId}
        `,
      });
      const countUnapproved = SqlSchema.findOne({
        Request: Schema.Struct({}),
        Result: CountRow,
        execute: () => sql`
          SELECT COUNT(*) AS count FROM mai_server_oauth_clients
          WHERE approved_at IS NULL
        `,
      });
      const evictOldestUnapproved = (count: number) =>
        sql`
          DELETE FROM mai_server_oauth_clients WHERE client_id IN (
            SELECT client.client_id FROM mai_server_oauth_clients AS client
            WHERE client.approved_at IS NULL
            ORDER BY EXISTS (
                SELECT 1 FROM mai_server_oauth_requests AS request
                WHERE request.client_id = client.client_id
                  AND request.csrf_hash IS NOT NULL
              ) ASC,
              client.created_at ASC, client.client_id ASC
            LIMIT ${count}
          )
        `;
      const requestColumns = sql.literal(`
        id, client_id AS clientId, redirect_uri AS redirectUri,
        code_challenge AS codeChallenge, state,
        requested_scope AS requestedScope, resource,
        browser_hash AS browserHash, csrf_hash AS csrfHash,
        created_at AS createdAt
      `);
      const findRequest = SqlSchema.findOneOption({
        Request: Schema.Struct({ id: Schema.String, since: Schema.Int }),
        Result: RequestRow,
        execute: ({ id, since }) => sql`
          SELECT ${requestColumns} FROM mai_server_oauth_requests
          WHERE id = ${id} AND created_at > ${since}
        `,
      });
      const takeRequest = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: RequestRow,
        execute: (id) => sql`
          DELETE FROM mai_server_oauth_requests WHERE id = ${id}
          RETURNING ${requestColumns}
        `,
      });
      const findCode = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: CodeRow,
        execute: (codeHash) => sql`
          SELECT client_id AS clientId, redirect_uri AS redirectUri,
            code_challenge AS codeChallenge, scope, resource,
            created_at AS createdAt, redeemed_at AS redeemedAt,
            connection_id AS connectionId
          FROM mai_server_oauth_codes WHERE code_hash = ${codeHash}
        `,
      });
      const connectionColumns = sql.literal(`
        connection.id, connection.client_id AS clientId,
        connection.client_name AS clientName,
        connection.redirect_uri AS redirectUri, connection.scope,
        connection.created_at AS createdAt,
        connection.revoked_at AS revokedAt,
        (SELECT MAX(last_used_at) FROM mai_server_credentials
          WHERE connection_id = connection.id) AS lastUsedAt
      `);
      const findConnection = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: ConnectionRow,
        execute: (id) => sql`
          SELECT ${connectionColumns}
          FROM mai_server_oauth_connections AS connection
          WHERE connection.id = ${id}
        `,
      });
      const listActiveConnections = SqlSchema.findAll({
        Request: Schema.Struct({}),
        Result: ConnectionRow,
        execute: () => sql`
          SELECT ${connectionColumns}
          FROM mai_server_oauth_connections AS connection
          WHERE connection.revoked_at IS NULL
          ORDER BY connection.created_at
        `,
      });
      const findRefresh = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: RefreshRow,
        execute: (tokenHash) => sql`
          SELECT connection_id AS connectionId, expires_at AS expiresAt,
            used_at AS usedAt
          FROM mai_server_oauth_refresh_tokens WHERE token_hash = ${tokenHash}
        `,
      });

      const removeExpired = (now: number) =>
        Effect.all([
          sql`DELETE FROM mai_server_oauth_requests WHERE created_at <= ${now - RequestLifetimeMillis}`,
          sql`DELETE FROM mai_server_oauth_codes WHERE created_at <= ${now - RedeemedCodeRetentionMillis}`,
          sql`DELETE FROM mai_server_oauth_clients WHERE approved_at IS NULL AND created_at <= ${now - UnapprovedClientLifetimeMillis}`,
          sql`DELETE FROM mai_server_oauth_refresh_tokens WHERE expires_at <= ${now}`,
        ]);

      const revokeConnectionRows = (options: {
        readonly id: ConnectionId;
        readonly now: number;
      }) =>
        Effect.gen(function* () {
          const revoked = yield* sql`
            UPDATE mai_server_oauth_connections SET revoked_at = ${options.now}
            WHERE id = ${options.id} AND revoked_at IS NULL
            RETURNING id
          `;
          yield* sql`
            UPDATE mai_server_credentials SET revoked_at = ${options.now}
            WHERE connection_id = ${options.id} AND revoked_at IS NULL
          `;
          yield* sql`
            DELETE FROM mai_server_oauth_refresh_tokens
            WHERE connection_id = ${options.id}
          `;
          yield* sockets.closeFor(CredentialId.make(options.id));
          return Array.isReadonlyArrayNonEmpty(revoked);
        });

      const issueTokens = (connection: {
        readonly id: ConnectionId;
        readonly clientName: string;
        readonly scope: ConnectionScope;
        readonly now: number;
      }) =>
        Effect.gen(function* () {
          const access = yield* credentials.issueConnectionAccess({
            connectionId: CredentialId.make(connection.id),
            name: connection.clientName,
            scope: connection.scope,
          });
          const refresh = `mai_refresh_${yield* secrets.secret}`;
          yield* sql`
            INSERT INTO mai_server_oauth_refresh_tokens ${sql.insert({
              token_hash: yield* secrets.hash(refresh),
              connection_id: connection.id,
              created_at: connection.now,
              expires_at: connection.now + RefreshLifetimeMillis,
            })}
          `;
          return new TokenResponse({
            access_token: access.token,
            token_type: "Bearer",
            expires_in: access.expiresInSeconds,
            refresh_token: refresh,
            scope: connection.scope,
          });
        });

      const register = Effect.fn("OAuthStore.register")(function* (
        request: ClientRegistrationRequest
      ) {
        const redirectUris = request.redirect_uris ?? [];
        if (
          !Array.isReadonlyArrayNonEmpty(redirectUris) ||
          redirectUris.length > MaxRedirectUris
        ) {
          return yield* _badRequest({
            error: "invalid_redirect_uri",
            description: `Give between 1 and ${MaxRedirectUris} redirect_uris.`,
          });
        }
        const refused = redirectUris.filter((uri) =>
          Option.isNone(redirectDestination(uri))
        );
        if (Array.isReadonlyArrayNonEmpty(refused)) {
          return yield* _badRequest({
            error: "invalid_redirect_uri",
            description:
              "Each redirect URI must be https, http on localhost, 127.0.0.1 or [::1], or an app's own scheme such as cursor:, without a fragment or user info. Browser schemes such as javascript:, data: and file: are refused.",
          });
        }
        if (
          request.token_endpoint_auth_method !== undefined &&
          request.token_endpoint_auth_method !== "none"
        ) {
          return yield* _badRequest({
            error: "invalid_client_metadata",
            description:
              "Only public clients are supported: token_endpoint_auth_method must be none.",
          });
        }
        const grantTypes = request.grant_types ?? ["authorization_code"];
        const responseTypes = request.response_types ?? ["code"];
        if (
          !grantTypes.every(
            (grant) =>
              grant === "authorization_code" || grant === "refresh_token"
          ) ||
          !responseTypes.every((type) => type === "code")
        ) {
          return yield* _badRequest({
            error: "invalid_client_metadata",
            description:
              "Only the authorization_code and refresh_token grants and the code response type are supported.",
          });
        }
        const now = yield* Clock.currentTimeMillis;
        yield* removeExpired(now);
        const unapproved = countUnapproved({}).pipe(
          Effect.catchTags({
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
          })
        );
        const waiting = yield* unapproved;
        if (waiting.count >= MaxUnapprovedClients) {
          yield* evictOldestUnapproved(
            waiting.count - MaxUnapprovedClients + 1
          );
        }
        const pending = yield* unapproved;
        if (pending.count >= MaxUnapprovedClients) {
          return yield* new OAuthTooManyRegistrations({
            error: "temporarily_unavailable",
            error_description:
              "Too many clients are waiting for the owner's approval. Try again in a few minutes.",
          });
        }
        const clientId = `mai_client_${yield* secrets.identifier}`;
        const cleanedName = Array.fromIterable(request.client_name ?? "")
          .filter((character) => character >= " " && character !== "\u007f")
          .join("")
          .trim()
          .slice(0, MaxClientNameLength);
        const clientName = cleanedName === "" ? "MCP client" : cleanedName;
        const encodedUris = yield* Schema.encodeEffect(RedirectUris)(
          redirectUris
        ).pipe(Effect.orDie);
        yield* sql`
          INSERT INTO mai_server_oauth_clients ${sql.insert({
            client_id: clientId,
            client_name: clientName,
            redirect_uris: encodedUris,
            created_at: now,
          })}
        `;
        return new ClientRegistration({
          client_id: clientId,
          client_id_issued_at: Math.floor(now / 1000),
          client_name: clientName,
          redirect_uris: redirectUris,
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        });
      });

      const start = Effect.fn("OAuthStore.start")(function* (options: {
        readonly clientId: string;
        readonly redirectUri: string;
        readonly codeChallenge: string;
        readonly state: string | null;
        readonly requestedScope: ConnectionScope;
        readonly resource: string;
      }) {
        const now = yield* Clock.currentTimeMillis;
        yield* removeExpired(now);
        const requestId = yield* secrets.secret;
        const browserBinding = yield* secrets.secret;
        yield* sql`
          INSERT INTO mai_server_oauth_requests ${sql.insert({
            id: requestId,
            client_id: options.clientId,
            redirect_uri: options.redirectUri,
            code_challenge: options.codeChallenge,
            state: options.state,
            requested_scope: options.requestedScope,
            resource: options.resource,
            browser_hash: yield* secrets.hash(browserBinding),
            created_at: now,
          })}
        `;
        return { requestId, browserBinding };
      });

      const liveRequest = (options: {
        readonly requestId: string;
        readonly browserBinding: string;
        readonly now: number;
      }) =>
        Effect.gen(function* () {
          const request = yield* findRequest({
            id: options.requestId,
            since: options.now - RequestLifetimeMillis,
          });
          if (Option.isNone(request)) {
            return Option.none<AuthorizationRequest>();
          }
          const bound = yield* secrets.matches({
            value: options.browserBinding,
            hash: request.value.browserHash,
          });
          return bound ? request : Option.none<AuthorizationRequest>();
        });

      const consentFor = (request: AuthorizationRequest) =>
        Effect.gen(function* () {
          const client = yield* findClientRow(request.clientId);
          if (Option.isNone(client)) {
            return Option.none<ConsentView>();
          }
          const csrf = yield* secrets.secret;
          yield* sql`
            UPDATE mai_server_oauth_requests SET csrf_hash = ${yield* secrets.hash(csrf)}
            WHERE id = ${request.id}
          `;
          return Option.some<ConsentView>({
            request,
            client: client.value,
            csrf,
          });
        });

      const consent = Effect.fn("OAuthStore.consent")(function* (options: {
        readonly requestId: string;
        readonly browserBinding: string;
      }) {
        const now = yield* Clock.currentTimeMillis;
        const request = yield* liveRequest({ ...options, now });
        return Option.isNone(request)
          ? Option.none<ConsentView>()
          : yield* consentFor(request.value);
      });

      const decide = Effect.fn("OAuthStore.decide")(function* (options: {
        readonly requestId: string;
        readonly browserBinding: string;
        readonly csrf: string;
        readonly approve: boolean;
        readonly ownerVerified: boolean;
        readonly scope: ConnectionScope;
        readonly issuer: string;
      }) {
        const now = yield* Clock.currentTimeMillis;
        const refused = (message: string): Decision => ({
          _tag: "Refused",
          message,
        });
        const live = yield* liveRequest({ ...options, now });
        if (Option.isNone(live) || live.value.csrfHash === null) {
          return refused(
            "This approval expired or was opened in another browser. Start the connection again from the app."
          );
        }
        const csrfValid = yield* secrets.matches({
          value: options.csrf,
          hash: live.value.csrfHash,
        });
        if (!csrfValid) {
          return refused(
            "This form is out of date. Reload the approval page and try again."
          );
        }
        if (options.approve && !options.ownerVerified) {
          const view = yield* consentFor(live.value);
          return Option.match(view, {
            onNone: () =>
              refused(
                "The app is no longer registered. Start connecting again from the app."
              ),
            onSome: (current): Decision => ({
              _tag: "OwnerCodeWrong",
              view: current,
            }),
          });
        }
        const request = yield* takeRequest(live.value.id);
        if (Option.isNone(request)) {
          return refused("This approval was already used.");
        }
        const location = new URL(request.value.redirectUri);
        if (request.value.state !== null) {
          location.searchParams.set("state", request.value.state);
        }
        location.searchParams.set("iss", options.issuer);
        if (!options.approve) {
          location.searchParams.set("error", "access_denied");
          location.searchParams.set(
            "error_description",
            "The owner declined the connection."
          );
          return _redirect(location.toString());
        }
        const code = yield* secrets.secret;
        yield* sql`
          INSERT INTO mai_server_oauth_codes ${sql.insert({
            code_hash: yield* secrets.hash(code),
            client_id: request.value.clientId,
            redirect_uri: request.value.redirectUri,
            code_challenge: request.value.codeChallenge,
            scope: options.scope,
            resource: request.value.resource,
            created_at: now,
          })}
        `;
        yield* sql`
          UPDATE mai_server_oauth_clients SET approved_at = COALESCE(approved_at, ${now})
          WHERE client_id = ${request.value.clientId}
        `;
        location.searchParams.set("code", code);
        return _redirect(location.toString());
      });

      const exchangeCode = (options: {
        readonly request: TokenRequest;
        readonly resource: string;
        readonly now: number;
      }) =>
        Effect.gen(function* () {
          const { request, now } = options;
          if (
            request.code === undefined ||
            request.code_verifier === undefined ||
            request.redirect_uri === undefined ||
            request.client_id === undefined
          ) {
            return yield* _badRequest({
              error: "invalid_request",
              description:
                "code, code_verifier, redirect_uri and client_id are required.",
            });
          }
          const codeHash = yield* secrets.hash(request.code);
          const found = yield* findCode(codeHash);
          if (Option.isNone(found)) {
            return yield* _invalidGrant(
              "The authorization code is invalid or expired."
            );
          }
          const code = found.value;
          if (code.redeemedAt !== null) {
            if (code.connectionId !== null) {
              yield* revokeConnectionRows({ id: code.connectionId, now });
            }
            return yield* _invalidGrant(
              "The authorization code was already used. The connection it created is revoked."
            );
          }
          if (now - code.createdAt > CodeLifetimeMillis) {
            return yield* _invalidGrant("The authorization code expired.");
          }
          if (
            code.clientId !== request.client_id ||
            code.redirectUri !== request.redirect_uri
          ) {
            return yield* _invalidGrant(
              "The code was issued to another client or redirect_uri."
            );
          }
          if (
            request.resource !== undefined &&
            request.resource !== code.resource
          ) {
            return yield* _badRequest({
              error: "invalid_target",
              description: `The only resource this server issues tokens for is ${options.resource}.`,
            });
          }
          const challenge = yield* secrets.pkceChallenge(request.code_verifier);
          if (
            !/^[A-Za-z0-9._~-]{43,128}$/.test(request.code_verifier) ||
            challenge !== code.codeChallenge
          ) {
            return yield* _invalidGrant("The PKCE code_verifier is wrong.");
          }
          const client = yield* findClientRow(code.clientId);
          const connectionId = ConnectionId.make(yield* secrets.identifier);
          const clientName = Option.match(client, {
            onNone: () => "MCP client",
            onSome: (value) => value.clientName,
          });
          yield* sql`
            INSERT INTO mai_server_oauth_connections ${sql.insert({
              id: connectionId,
              client_id: code.clientId,
              client_name: clientName,
              redirect_uri: code.redirectUri,
              scope: code.scope,
              resource: code.resource,
              created_at: now,
            })}
          `;
          yield* sql`
            UPDATE mai_server_oauth_codes
            SET redeemed_at = ${now}, connection_id = ${connectionId}
            WHERE code_hash = ${codeHash}
          `;
          return yield* issueTokens({
            id: connectionId,
            clientName,
            scope: code.scope,
            now,
          });
        });

      const refresh = (options: {
        readonly request: TokenRequest;
        readonly now: number;
      }) =>
        Effect.gen(function* () {
          const { request, now } = options;
          if (request.refresh_token === undefined) {
            return yield* _badRequest({
              error: "invalid_request",
              description: "refresh_token is required.",
            });
          }
          const tokenHash = yield* secrets.hash(request.refresh_token);
          const found = yield* findRefresh(tokenHash);
          if (Option.isNone(found)) {
            return yield* _invalidGrant("The refresh token is invalid.");
          }
          yield* sql`
            UPDATE mai_server_oauth_refresh_tokens SET used_at = ${now}
            WHERE token_hash = ${tokenHash} AND used_at IS NULL
          `;
          if (found.value.usedAt !== null) {
            yield* revokeConnectionRows({
              id: found.value.connectionId,
              now,
            });
            return yield* _invalidGrant(
              "This refresh token was already used, so the connection is revoked. Connect again."
            );
          }
          const connection = yield* findConnection(found.value.connectionId);
          if (
            Option.isNone(connection) ||
            connection.value.revokedAt !== null ||
            found.value.expiresAt <= now
          ) {
            return yield* _invalidGrant(
              "The connection was revoked or the refresh token expired."
            );
          }
          if (
            request.client_id !== undefined &&
            request.client_id !== connection.value.clientId
          ) {
            return yield* _invalidGrant(
              "The refresh token was issued to another client."
            );
          }
          return yield* issueTokens({
            id: connection.value.id,
            clientName: connection.value.clientName,
            scope: connection.value.scope,
            now,
          });
        });

      const token = Effect.fn("OAuthStore.token")(
        function* (options: {
          readonly request: TokenRequest;
          readonly resource: string;
        }) {
          const now = yield* Clock.currentTimeMillis;
          yield* removeExpired(now);
          if (options.request.grant_type === "authorization_code") {
            return yield* exchangeCode({ ...options, now });
          }
          if (options.request.grant_type === "refresh_token") {
            return yield* refresh({ request: options.request, now });
          }
          return yield* _badRequest({
            error: "unsupported_grant_type",
            description:
              "Use the authorization_code or refresh_token grant type.",
          });
        },
        (effect) =>
          effect.pipe(
            Effect.map(Result.succeed),
            Effect.catchTag("OAuthBadRequest", (error) =>
              Effect.succeed(Result.fail(error))
            ),
            sql.withTransaction,
            Effect.flatMap(Effect.fromResult)
          )
      );

      const summary = (row: ConnectionRow) =>
        new ConnectionSummary({
          id: row.id,
          clientId: row.clientId,
          clientName: row.clientName,
          redirectHost: Option.match(redirectDestination(row.redirectUri), {
            onNone: () => row.redirectUri,
            onSome: destinationLabel,
          }),
          scope: row.scope,
          createdAt: row.createdAt,
          lastUsedAt: row.lastUsedAt,
        });

      return OAuthStore.of({
        register,
        findClient: (clientId) =>
          findClientRow(clientId).pipe(
            Effect.catchTag("SchemaError", Effect.die)
          ),
        start,
        consent: (options) =>
          consent(options).pipe(Effect.catchTag("SchemaError", Effect.die)),
        decide: (options) =>
          decide(options).pipe(
            Effect.catchTag("SchemaError", Effect.die),
            sql.withTransaction
          ),
        token: (options) =>
          token(options).pipe(Effect.catchTag("SchemaError", Effect.die)),
        listConnections: listActiveConnections({}).pipe(
          Effect.map((rows) => rows.map(summary)),
          Effect.catchTag("SchemaError", Effect.die)
        ),
        revokeConnection: (id) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const revoked = yield* revokeConnectionRows({ id, now }).pipe(
              sql.withTransaction
            );
            if (!revoked) {
              return yield* new ConnectionNotFound({
                message: "No active connection has this id.",
              });
            }
          }),
      });
    })
  );
}
