import { Clock, Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

import { Secrets } from "./secrets.ts";

const PendingLoginLifetimeMillis = 10 * 60 * 1000;
const LoginCodeLifetimeMillis = 2 * 60 * 1000;

const PendingLoginRow = Schema.Struct({
  codeChallenge: Schema.String,
  redirectUri: Schema.String,
});

const LoginCodeRow = Schema.Struct({ codeChallenge: Schema.String });

export interface StartedLogin {
  readonly state: string;
  readonly browserBinding: string;
}

export class Logins extends Context.Service<
  Logins,
  {
    readonly start: (options: {
      readonly codeChallenge: string;
      readonly redirectUri: string;
    }) => Effect.Effect<StartedLogin, SqlError>;
    readonly takePending: (
      login: StartedLogin
    ) => Effect.Effect<Option.Option<typeof PendingLoginRow.Type>, SqlError>;
    readonly issueCode: (
      codeChallenge: string
    ) => Effect.Effect<string, SqlError>;
    readonly redeemCode: (options: {
      readonly code: string;
      readonly codeVerifier: string;
    }) => Effect.Effect<boolean, SqlError>;
  }
>()("@mai/server/Logins") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const secrets = yield* Secrets;

      const takePendingRow = SqlSchema.findOneOption({
        Request: Schema.Struct({ stateHash: Schema.String, since: Schema.Int }),
        Result: PendingLoginRow,
        execute: ({ stateHash, since }) => sql`
          DELETE FROM mai_server_pending_logins
          WHERE state_hash = ${stateHash} AND created_at > ${since}
          RETURNING code_challenge AS codeChallenge, redirect_uri AS redirectUri
        `,
      });

      const takeCodeRow = SqlSchema.findOneOption({
        Request: Schema.Struct({ codeHash: Schema.String, since: Schema.Int }),
        Result: LoginCodeRow,
        execute: ({ codeHash, since }) => sql`
          DELETE FROM mai_server_login_codes
          WHERE code_hash = ${codeHash} AND created_at > ${since}
          RETURNING code_challenge AS codeChallenge
        `,
      });

      const bindingHash = ({ state, browserBinding }: StartedLogin) =>
        secrets.hash(`${state}.${browserBinding}`);

      const removeExpired = (now: number) =>
        Effect.all([
          sql`DELETE FROM mai_server_pending_logins WHERE created_at <= ${now - PendingLoginLifetimeMillis}`,
          sql`DELETE FROM mai_server_login_codes WHERE created_at <= ${now - LoginCodeLifetimeMillis}`,
        ]);

      return Logins.of({
        start: ({ codeChallenge, redirectUri }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            yield* removeExpired(now);
            const login: StartedLogin = {
              state: yield* secrets.secret,
              browserBinding: yield* secrets.secret,
            };
            const stateHash = yield* bindingHash(login);
            yield* sql`
              INSERT INTO mai_server_pending_logins ${sql.insert({
                state_hash: stateHash,
                code_challenge: codeChallenge,
                redirect_uri: redirectUri,
                created_at: now,
              })}
            `;
            return login;
          }),
        takePending: (login) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const stateHash = yield* bindingHash(login);
            return yield* takePendingRow({
              stateHash,
              since: now - PendingLoginLifetimeMillis,
            });
          }).pipe(Effect.catchTag("SchemaError", Effect.die)),
        issueCode: (codeChallenge) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const code = yield* secrets.secret;
            const codeHash = yield* secrets.hash(code);
            yield* sql`
              INSERT INTO mai_server_login_codes ${sql.insert({
                code_hash: codeHash,
                code_challenge: codeChallenge,
                created_at: now,
              })}
            `;
            return code;
          }),
        redeemCode: ({ code, codeVerifier }) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const codeHash = yield* secrets.hash(code);
            const row = yield* takeCodeRow({
              codeHash,
              since: now - LoginCodeLifetimeMillis,
            });
            if (Option.isNone(row)) {
              return false;
            }
            const challenge = yield* secrets.pkceChallenge(codeVerifier);
            return challenge === row.value.codeChallenge;
          }).pipe(Effect.catchTag("SchemaError", Effect.die)),
      });
    })
  );
}
