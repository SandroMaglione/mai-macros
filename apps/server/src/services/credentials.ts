import { Caller, CallerKind, CredentialId } from "@mai/api/caller";
import { CredentialNotFound, Unauthenticated } from "@mai/api/errors";
import { CredentialSummary, IssuedCredential } from "@mai/api/http/api";
import { ApiScope } from "@mai/api/scopes";
import {
  Array,
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { Secrets } from "./secrets.ts";
import { Sockets } from "./sockets.ts";

const SessionLifetimeMillis = 180 * 24 * 60 * 60 * 1000;
const LastUsedResolutionMillis = 60 * 1000;

export const TokenPattern = /^mai_([a-f0-9]{20})_([A-Za-z0-9_-]{43})$/;

const ConnectionAccessLifetimeMillis = 60 * 60 * 1000;

const CredentialRow = Schema.Struct({
  id: CredentialId,
  kind: Schema.Literals(["session", "token"]),
  name: Schema.String,
  scope: ApiScope,
  secretHash: Schema.String,
  createdAt: Schema.Int,
  lastUsedAt: Schema.NullOr(Schema.Int),
  expiresAt: Schema.NullOr(Schema.Int),
});
type CredentialRow = typeof CredentialRow.Type;

const AuthenticationRow = Schema.Struct({
  id: CredentialId,
  kind: CallerKind,
  name: Schema.String,
  scope: ApiScope,
  secretHash: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.Int),
  connectionId: Schema.NullOr(CredentialId),
  connectionName: Schema.NullOr(Schema.String),
  connectionScope: Schema.NullOr(ApiScope),
  connectionRevokedAt: Schema.NullOr(Schema.Int),
});

const _summary = (row: CredentialRow) =>
  new CredentialSummary({
    id: row.id,
    kind: row.kind,
    name: row.name,
    scope: row.scope,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
  });

const unauthenticated = new Unauthenticated({
  message: "A valid bearer token is required.",
});

export class Credentials extends Context.Service<
  Credentials,
  {
    readonly authenticate: (
      token: Redacted.Redacted<string>
    ) => Effect.Effect<Caller, Unauthenticated | SqlError>;
    readonly issue: (options: {
      readonly kind: "session" | "token";
      readonly name: string;
      readonly scope: ApiScope;
    }) => Effect.Effect<IssuedCredential, SqlError>;
    readonly issueConnectionAccess: (options: {
      readonly connectionId: CredentialId;
      readonly name: string;
      readonly scope: ApiScope;
    }) => Effect.Effect<
      { readonly token: string; readonly expiresInSeconds: number },
      SqlError
    >;
    readonly list: Effect.Effect<readonly CredentialSummary[], SqlError>;
    readonly revoke: (
      id: CredentialId
    ) => Effect.Effect<void, CredentialNotFound | SqlError>;
  }
>()("@mai/server/Credentials") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const secrets = yield* Secrets;
      const sockets = yield* Sockets;

      const findActive = SqlSchema.findOneOption({
        Request: Schema.Struct({ id: Schema.String, now: Schema.Int }),
        Result: AuthenticationRow,
        execute: ({ id, now }) => sql`
          SELECT credential.id, credential.kind, credential.name,
            credential.scope, credential.secret_hash AS secretHash,
            credential.last_used_at AS lastUsedAt,
            connection.id AS connectionId,
            connection.client_name AS connectionName,
            connection.scope AS connectionScope,
            connection.revoked_at AS connectionRevokedAt
          FROM mai_server_credentials AS credential
          LEFT JOIN mai_server_oauth_connections AS connection
            ON connection.id = credential.connection_id
          WHERE credential.id = ${id}
            AND credential.revoked_at IS NULL
            AND (credential.expires_at IS NULL OR credential.expires_at > ${now})
        `,
      });

      const listActive = SqlSchema.findAll({
        Request: Schema.Struct({ now: Schema.Int }),
        Result: CredentialRow,
        execute: ({ now }) => sql`
          SELECT id, kind, name, scope, secret_hash AS secretHash,
            created_at AS createdAt, last_used_at AS lastUsedAt,
            expires_at AS expiresAt
          FROM mai_server_credentials
          WHERE revoked_at IS NULL
            AND kind IN ('session', 'token')
            AND (expires_at IS NULL OR expires_at > ${now})
          ORDER BY created_at
        `,
      });

      const authenticate = Effect.fn("Credentials.authenticate")(function* (
        token: Redacted.Redacted<string>
      ) {
        const match = TokenPattern.exec(Redacted.value(token));
        if (match === null) {
          return yield* unauthenticated;
        }
        const [, id = "", secret = ""] = match;
        const now = yield* Clock.currentTimeMillis;
        const row = yield* findActive({ id, now }).pipe(
          Effect.catchTag("SchemaError", Effect.die)
        );
        if (Option.isNone(row)) {
          return yield* unauthenticated;
        }
        const valid = yield* secrets.matches({
          value: secret,
          hash: row.value.secretHash,
        });
        const found = row.value;
        const caller =
          found.kind !== "connection"
            ? Option.some(
                new Caller({
                  id: found.id,
                  kind: found.kind,
                  name: found.name,
                  scope: found.scope,
                })
              )
            : found.connectionId === null ||
                found.connectionName === null ||
                found.connectionScope === null ||
                found.connectionRevokedAt !== null
              ? Option.none<Caller>()
              : Option.some(
                  new Caller({
                    id: found.connectionId,
                    kind: "connection",
                    name: found.connectionName,
                    scope: found.connectionScope,
                  })
                );
        if (!valid || Option.isNone(caller)) {
          return yield* unauthenticated;
        }
        if (now - (row.value.lastUsedAt ?? 0) > LastUsedResolutionMillis) {
          yield* sql`
            UPDATE mai_server_credentials SET last_used_at = ${now}
            WHERE id = ${row.value.id}
          `;
        }
        return caller.value;
      });

      const issueConnectionAccess = Effect.fn(
        "Credentials.issueConnectionAccess"
      )(function* (options: {
        readonly connectionId: CredentialId;
        readonly name: string;
        readonly scope: ApiScope;
      }) {
        const id = yield* secrets.identifier;
        const secret = yield* secrets.secret;
        const secretHash = yield* secrets.hash(secret);
        const now = yield* Clock.currentTimeMillis;
        yield* sql`
          DELETE FROM mai_server_credentials
          WHERE connection_id = ${options.connectionId}
            AND expires_at <= ${now}
        `;
        yield* sql`
          INSERT INTO mai_server_credentials ${sql.insert({
            id,
            kind: "connection",
            name: options.name,
            scope: options.scope,
            secret_hash: secretHash,
            created_at: now,
            expires_at: now + ConnectionAccessLifetimeMillis,
            connection_id: options.connectionId,
          })}
        `;
        return {
          token: `mai_${id}_${secret}`,
          expiresInSeconds: ConnectionAccessLifetimeMillis / 1000,
        };
      });

      const issue = Effect.fn("Credentials.issue")(function* (options: {
        readonly kind: "session" | "token";
        readonly name: string;
        readonly scope: ApiScope;
      }) {
        const id = yield* secrets.identifier;
        const secret = yield* secrets.secret;
        const secretHash = yield* secrets.hash(secret);
        const now = yield* Clock.currentTimeMillis;
        const row: CredentialRow = {
          id: CredentialId.make(id),
          kind: options.kind,
          name: options.name,
          scope: options.scope,
          secretHash,
          createdAt: now,
          lastUsedAt: null,
          expiresAt:
            options.kind === "session" ? now + SessionLifetimeMillis : null,
        };
        yield* sql`
          INSERT INTO mai_server_credentials ${sql.insert({
            id: row.id,
            kind: row.kind,
            name: row.name,
            scope: row.scope,
            secret_hash: row.secretHash,
            created_at: row.createdAt,
            expires_at: row.expiresAt,
          })}
        `;
        return new IssuedCredential({
          token: `mai_${id}_${secret}`,
          credential: _summary(row),
        });
      });

      const revoke = Effect.fn("Credentials.revoke")(function* (
        id: CredentialId
      ) {
        const now = yield* Clock.currentTimeMillis;
        const revoked = yield* sql`
          UPDATE mai_server_credentials SET revoked_at = ${now}
          WHERE id = ${id} AND revoked_at IS NULL AND kind IN ('session', 'token')
          RETURNING id
        `;
        if (!Array.isReadonlyArrayNonEmpty(revoked)) {
          return yield* new CredentialNotFound({
            message: "No active credential has this id.",
          });
        }
        yield* sockets.closeFor(id);
      });

      return Credentials.of({
        authenticate,
        issue,
        issueConnectionAccess,
        list: Clock.currentTimeMillis.pipe(
          Effect.flatMap((now) => listActive({ now })),
          Effect.map((rows) => rows.map(_summary)),
          Effect.catchTag("SchemaError", Effect.die)
        ),
        revoke,
      });
    })
  );
}
