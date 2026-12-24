import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    ALTER TABLE meal_entries
    ADD COLUMN time_offset_minutes INTEGER DEFAULT NULL
      CHECK (time_offset_minutes IS NULL OR eaten_at IS NOT NULL)
  `;

  yield* sql`
    ALTER TABLE meal_entries
    ADD COLUMN time_approximate INTEGER NOT NULL DEFAULT 0
      CHECK (
        time_approximate IN (0, 1) AND
        (time_approximate = 0 OR eaten_at IS NOT NULL)
      )
  `;

  yield* sql`
    ALTER TABLE meal_entries
    ADD COLUMN day_period TEXT DEFAULT NULL
      CHECK (
        day_period IS NULL OR
        (
          day_period IN ('morning', 'afternoon', 'evening', 'night') AND
          eaten_at IS NULL
        )
      )
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN time_offset_minutes INTEGER DEFAULT NULL
      CHECK (time_offset_minutes IS NULL OR occurred_at IS NOT NULL)
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN time_approximate INTEGER NOT NULL DEFAULT 0
      CHECK (
        time_approximate IN (0, 1) AND
        (time_approximate = 0 OR occurred_at IS NOT NULL)
      )
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN day_period TEXT DEFAULT NULL
      CHECK (
        day_period IS NULL OR
        (
          day_period IN ('morning', 'afternoon', 'evening', 'night') AND
          occurred_at IS NULL
        )
      )
  `;

  yield* sql`
    ALTER TABLE recorded_events
    ADD COLUMN attributes TEXT NOT NULL DEFAULT '[]'
      CHECK (json_valid(attributes))
  `;

  yield* sql`
    ALTER TABLE recordable_events
    ADD COLUMN attributes TEXT NOT NULL DEFAULT '[]'
      CHECK (json_valid(attributes))
  `;
});
