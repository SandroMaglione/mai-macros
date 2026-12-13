import { Clock, Context, Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import { firstNumberOrNull } from "./sql-values.ts";

export interface AlarmClock {
  readonly set: (delayMillis: number) => Promise<void>;
  readonly clear: () => Promise<void>;
}

export class Alarms extends Context.Service<Alarms, AlarmClock>()(
  "@mai/server/Alarms"
) {}

export const wakeBy = (at: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const alarms = yield* Alarms;
    const now = yield* Clock.currentTimeMillis;
    const scheduled = yield* firstNumberOrNull(
      sql`SELECT next_check_at AS value FROM mai_server_schedule WHERE id = 1`
    );
    if (scheduled !== null && scheduled > now && scheduled <= at) {
      return;
    }
    yield* sql`UPDATE mai_server_schedule SET next_check_at = ${at} WHERE id = 1`;
    yield* Effect.promise(() => alarms.set(Math.max(0, at - now)));
  });
