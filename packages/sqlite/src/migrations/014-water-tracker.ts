import { WaterTracker } from "@mai/event-tracking/domain";
import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

const _nowMillis = `CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;

const _hasWater = `EXISTS (SELECT 1 FROM daily_logs WHERE water_servings > 0)`;

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const nameKey = WaterTracker.name.toLowerCase();

  yield* sql`
    UPDATE recordable_events
    SET
      name = name || CASE
        WHEN EXISTS (
          SELECT 1 FROM recordable_events AS other
          WHERE other.name_key = recordable_events.name_key || ' (old)'
        ) THEN ' (old ' || substr(id, 1, 8) || ')'
        ELSE ' (old)'
      END,
      name_key = name_key || CASE
        WHEN EXISTS (
          SELECT 1 FROM recordable_events AS other
          WHERE other.name_key = recordable_events.name_key || ' (old)'
        ) THEN ' (old ' || lower(substr(id, 1, 8)) || ')'
        ELSE ' (old)'
      END
    WHERE name_key = ${nameKey} AND id <> ${WaterTracker.id}
      AND ${sql.literal(_hasWater)}
  `;

  yield* sql`
    UPDATE recordable_events SET position = position + 1
    WHERE ${sql.literal(_hasWater)}
  `;

  yield* sql`
    INSERT INTO recordable_events
      (id, name, name_key, emoji, position, kind, unit, tap_amount, created_at, updated_at)
    SELECT
      ${WaterTracker.id},
      ${WaterTracker.name},
      ${nameKey},
      ${WaterTracker.emoji},
      0,
      'count',
      ${WaterTracker.unit},
      ${WaterTracker.tapAmount},
      ${sql.literal(_nowMillis)},
      ${sql.literal(_nowMillis)}
    WHERE ${sql.literal(_hasWater)}
  `;

  yield* sql`
    INSERT INTO recorded_events
      (id, recordable_event_id, date_key, value, ongoing, created_at, updated_at)
    SELECT
      ${WaterTracker.entryIdPrefix} ||
        substr('000000000000' || replace(date_key, '-', ''), -12),
      ${WaterTracker.id},
      date_key,
      water_servings * ${WaterTracker.litresPerLegacyServing},
      0,
      created_at,
      max(created_at, updated_at)
    FROM daily_logs
    WHERE water_servings > 0
  `;
});
