import { Effect, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const LatestMigrationRow = Schema.Struct({ migrationId: Schema.Number });

const ServerMigrations: readonly {
  readonly id: number;
  readonly name: string;
  readonly statements: readonly string[];
}[] = [
  {
    id: 1,
    name: "server-foundation",
    statements: [
      `CREATE TABLE mai_server_revision (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        revision INTEGER NOT NULL CHECK (revision >= 0)
      )`,
      `INSERT INTO mai_server_revision (id, revision) VALUES (1, 0)`,
      `CREATE TABLE mai_server_credentials (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('session', 'token')),
        name TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('read', 'log', 'admin')),
        secret_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER,
        expires_at INTEGER,
        revoked_at INTEGER
      )`,
      `CREATE TABLE mai_server_pending_logins (
        state_hash TEXT PRIMARY KEY NOT NULL,
        code_challenge TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE mai_server_login_codes (
        code_hash TEXT PRIMARY KEY NOT NULL,
        code_challenge TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE mai_server_owner_settings (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        time_zone TEXT
      )`,
      `INSERT INTO mai_server_owner_settings (id, time_zone) VALUES (1, NULL)`,
    ],
  },
];

export const runServerMigrations = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const findLatestMigration = SqlSchema.findAll({
    Request: Schema.Struct({}),
    Result: LatestMigrationRow,
    execute: () =>
      sql`
        SELECT migration_id AS migrationId
        FROM mai_server_migrations
        ORDER BY migration_id DESC
        LIMIT 1
      `,
  });
  yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* sql`
        CREATE TABLE IF NOT EXISTS mai_server_migrations (
          migration_id INTEGER PRIMARY KEY NOT NULL,
          name TEXT NOT NULL
        )
      `;
      const latest = yield* findLatestMigration({});
      const latestId = latest[0]?.migrationId ?? 0;
      yield* Effect.forEach(
        ServerMigrations.filter((migration) => migration.id > latestId),
        (migration) =>
          Effect.gen(function* () {
            yield* Effect.forEach(
              migration.statements,
              (statement) => sql.unsafe(statement),
              { discard: true }
            );
            yield* sql`
              INSERT INTO mai_server_migrations ${sql.insert({
                migration_id: migration.id,
                name: migration.name,
              })}
            `;
          }),
        { discard: true }
      );
    })
  );
});
