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
  {
    id: 2,
    name: "activity-undo-push-reminders",
    statements: [
      `CREATE TABLE mai_server_credentials_next (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('session', 'token')),
        name TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('read', 'agent', 'log', 'admin')),
        secret_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER,
        expires_at INTEGER,
        revoked_at INTEGER
      )`,
      `INSERT INTO mai_server_credentials_next
        (id, kind, name, scope, secret_hash, created_at, last_used_at, expires_at, revoked_at)
        SELECT id, kind, name, scope, secret_hash, created_at, last_used_at, expires_at, revoked_at
        FROM mai_server_credentials`,
      `DROP TABLE mai_server_credentials`,
      `ALTER TABLE mai_server_credentials_next RENAME TO mai_server_credentials`,
      `CREATE TABLE mai_server_activity (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id > 0),
        created_at INTEGER NOT NULL,
        caller_id TEXT NOT NULL,
        actor TEXT NOT NULL CHECK (json_valid(actor)),
        operation TEXT NOT NULL,
        summary TEXT NOT NULL CHECK (json_valid(summary)),
        undo_state TEXT NOT NULL CHECK (undo_state IN ('available', 'import', 'expired')),
        undoes_id INTEGER,
        undone_by_id INTEGER
      )`,
      `CREATE INDEX mai_server_activity_by_created_at ON mai_server_activity(created_at)`,
      `CREATE TABLE mai_server_row_changes (
        seq INTEGER PRIMARY KEY NOT NULL,
        activity_id INTEGER NOT NULL,
        table_name TEXT NOT NULL,
        row_key TEXT NOT NULL,
        before_row TEXT,
        after_row TEXT
      )`,
      `CREATE INDEX mai_server_row_changes_by_activity ON mai_server_row_changes(activity_id, seq)`,
      `CREATE INDEX mai_server_row_changes_by_row ON mai_server_row_changes(table_name, row_key, seq)`,
      `CREATE TABLE mai_server_capture (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        activity_id INTEGER
      )`,
      `INSERT INTO mai_server_capture (id, activity_id) VALUES (1, NULL)`,
      `CREATE TABLE mai_server_push_devices (
        expo_push_token TEXT PRIMARY KEY NOT NULL,
        credential_id TEXT NOT NULL,
        platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
        device_name TEXT NOT NULL,
        registered_at INTEGER NOT NULL
      )`,
      `CREATE TABLE mai_server_push_tickets (
        ticket_id TEXT PRIMARY KEY NOT NULL,
        expo_push_token TEXT NOT NULL,
        sent_at INTEGER NOT NULL
      )`,
      `CREATE TABLE mai_server_reminder_settings (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        settings TEXT NOT NULL CHECK (json_valid(settings))
      )`,
      `INSERT INTO mai_server_reminder_settings (id, settings) VALUES (1, '{}')`,
      `CREATE TABLE mai_server_reminders_sent (
        reminder_id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL,
        subject_date_key TEXT NOT NULL,
        meal_id TEXT,
        sent_at INTEGER NOT NULL,
        snoozed_until INTEGER
      )`,
      `CREATE TABLE mai_server_schedule (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        next_check_at INTEGER
      )`,
      `INSERT INTO mai_server_schedule (id, next_check_at) VALUES (1, NULL)`,
    ],
  },
  {
    id: 3,
    name: "mcp-oauth-connections",
    statements: [
      `CREATE TABLE mai_server_credentials_next (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('session', 'token', 'connection')),
        name TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('read', 'agent', 'log', 'admin')),
        secret_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER,
        expires_at INTEGER,
        revoked_at INTEGER,
        connection_id TEXT,
        CHECK ((kind = 'connection') = (connection_id IS NOT NULL))
      )`,
      `INSERT INTO mai_server_credentials_next
        (id, kind, name, scope, secret_hash, created_at, last_used_at, expires_at, revoked_at)
        SELECT id, kind, name, scope, secret_hash, created_at, last_used_at, expires_at, revoked_at
        FROM mai_server_credentials`,
      `DROP TABLE mai_server_credentials`,
      `ALTER TABLE mai_server_credentials_next RENAME TO mai_server_credentials`,
      `CREATE INDEX mai_server_credentials_by_connection ON mai_server_credentials(connection_id)`,
      `CREATE TABLE mai_server_oauth_clients (
        client_id TEXT PRIMARY KEY NOT NULL,
        client_name TEXT NOT NULL,
        redirect_uris TEXT NOT NULL CHECK (json_valid(redirect_uris)),
        created_at INTEGER NOT NULL,
        approved_at INTEGER
      )`,
      `CREATE TABLE mai_server_oauth_requests (
        id TEXT PRIMARY KEY NOT NULL,
        client_id TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        code_challenge TEXT NOT NULL,
        state TEXT,
        requested_scope TEXT NOT NULL CHECK (requested_scope IN ('read', 'agent')),
        resource TEXT NOT NULL,
        browser_hash TEXT NOT NULL,
        csrf_hash TEXT,
        owner_verified_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE mai_server_oauth_codes (
        code_hash TEXT PRIMARY KEY NOT NULL,
        client_id TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        code_challenge TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('read', 'agent')),
        resource TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        redeemed_at INTEGER,
        connection_id TEXT
      )`,
      `CREATE TABLE mai_server_oauth_connections (
        id TEXT PRIMARY KEY NOT NULL,
        client_id TEXT NOT NULL,
        client_name TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('read', 'agent')),
        resource TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      )`,
      `CREATE TABLE mai_server_oauth_refresh_tokens (
        token_hash TEXT PRIMARY KEY NOT NULL,
        connection_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      )`,
      `CREATE INDEX mai_server_oauth_refresh_tokens_by_connection ON mai_server_oauth_refresh_tokens(connection_id)`,
      `CREATE TABLE mai_server_mcp_idempotency (
        principal_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        tool TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        response TEXT NOT NULL CHECK (json_valid(response)),
        created_at INTEGER NOT NULL,
        PRIMARY KEY (principal_id, idempotency_key)
      )`,
    ],
  },
  {
    id: 4,
    name: "owner-code-sign-in",
    statements: [
      `DROP TABLE mai_server_pending_logins`,
      `DROP TABLE mai_server_login_codes`,
      `ALTER TABLE mai_server_oauth_requests DROP COLUMN owner_verified_at`,
      `UPDATE mai_server_credentials SET expires_at = NULL WHERE kind = 'session'`,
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
