import { Duration, Effect } from "effect";
import type { Clock } from "effect";

import { MaiData } from "../../src/data-object.ts";
import type { AlarmClock } from "../../src/services/alarms.ts";
import worker from "../../src/worker.ts";

let fixedNow: number | null = null;
let scheduledAlarm: number | null = null;

const _now = () => fixedNow ?? Date.now();

const testClock: Clock.Clock = {
  currentTimeMillisUnsafe: _now,
  currentTimeMillis: Effect.sync(_now),
  currentTimeNanosUnsafe: () => BigInt(_now()) * 1_000_000n,
  currentTimeNanos: Effect.sync(() => BigInt(_now()) * 1_000_000n),
  sleep: (duration) =>
    Effect.callback<void>((resume) => {
      const timer = setTimeout(
        () => resume(Effect.void),
        Duration.toMillis(duration)
      );
      return Effect.sync(() => clearTimeout(timer));
    }),
};

export class InspectableMaiData extends MaiData {
  protected override clock(): Clock.Clock {
    return testClock;
  }

  protected override alarmClock(): AlarmClock {
    return {
      set: async (delayMillis) => {
        scheduledAlarm = _now() + delayMillis;
      },
      clear: async () => {
        scheduledAlarm = null;
      },
    };
  }

  schema(): readonly Record<string, SqlStorageValue>[] {
    return this.ctx.storage.sql
      .exec(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%' ORDER BY type, name"
      )
      .toArray();
  }

  runSql(statement: string): readonly Record<string, SqlStorageValue>[] {
    return this.ctx.storage.sql.exec(statement).toArray();
  }

  expireCredential(id: string): void {
    this.ctx.storage.sql.exec(
      "UPDATE mai_server_credentials SET expires_at = 1 WHERE id = ?",
      id
    );
  }

  setNow(millis: number | null): void {
    fixedNow = millis;
  }

  restart(): void {
    this.ctx.abort("Restarted by a test");
  }

  scheduledAlarm(): number | null {
    return scheduledAlarm;
  }

  async fireAlarm(): Promise<void> {
    await this.alarm();
  }
}

export default worker;
