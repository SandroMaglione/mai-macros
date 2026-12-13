import { EventTrackingTimeZone } from "@mai/event-tracking/services/time-zone";
import { IanaTimeZone } from "@mai/api/time-zone";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

const SettingsRow = Schema.Struct({ timeZone: Schema.NullOr(IanaTimeZone) });

export class OwnerSettings extends Context.Service<
  OwnerSettings,
  {
    readonly timeZone: Effect.Effect<IanaTimeZone | null, SqlError>;
    readonly setTimeZone: (
      timeZone: IanaTimeZone
    ) => Effect.Effect<void, SqlError>;
  }
>()("@mai/server/OwnerSettings") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const read = SqlSchema.findOne({
        Request: Schema.Struct({}),
        Result: SettingsRow,
        execute: () => sql`
          SELECT time_zone AS timeZone FROM mai_server_owner_settings WHERE id = 1
        `,
      });
      return OwnerSettings.of({
        timeZone: read({}).pipe(
          Effect.map((row) => row.timeZone),
          Effect.catchTags({
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
          })
        ),
        setTimeZone: (timeZone) =>
          sql`
            UPDATE mai_server_owner_settings SET time_zone = ${timeZone} WHERE id = 1
          `.pipe(Effect.andThen(Effect.void)),
      });
    })
  );
}

export const OwnerTimeZoneLayer = Layer.effect(
  EventTrackingTimeZone,
  Effect.gen(function* () {
    const settings = yield* OwnerSettings;
    return EventTrackingTimeZone.of({
      current: settings.timeZone.pipe(
        Effect.map((zone) =>
          Option.getOrElse(
            Option.flatMap(Option.fromNullishOr(zone), DateTime.zoneMakeNamed),
            (): DateTime.TimeZone => DateTime.zoneMakeOffset(0)
          )
        ),
        Effect.orDie
      ),
    });
  })
);
