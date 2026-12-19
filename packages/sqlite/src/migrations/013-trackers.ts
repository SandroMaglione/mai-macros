import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    ALTER TABLE recordable_events
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'count'
      CHECK (kind IN ('count', 'score', 'note'))
  `;

  yield* sql`
    ALTER TABLE recordable_events
    ADD COLUMN unit TEXT DEFAULT NULL
      CHECK (unit IS NULL OR (length(trim(unit)) > 0 AND kind = 'count'))
  `;

  yield* sql`
    ALTER TABLE recordable_events
    ADD COLUMN tap_amount REAL DEFAULT NULL
      CHECK (tap_amount IS NULL OR (tap_amount > 0 AND kind = 'count'))
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN value REAL DEFAULT NULL
      CHECK (value IS NULL OR value > 0)
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN note TEXT DEFAULT NULL
      CHECK (note IS NULL OR length(trim(note)) > 0)
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN end_date_key TEXT DEFAULT NULL
      CHECK (end_date_key IS NULL OR end_date_key > date_key)
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN ongoing INTEGER NOT NULL DEFAULT 0
      CHECK (ongoing IN (0, 1) AND (ongoing = 0 OR end_date_key IS NULL))
  `;
});
