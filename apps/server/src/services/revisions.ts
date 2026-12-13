import { Revision } from "@mai/api/http/api";
import { Context, Effect, Layer, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

const RevisionRow = Schema.Struct({ revision: Revision });

export class Revisions extends Context.Service<
  Revisions,
  {
    readonly current: Effect.Effect<Revision, SqlError>;
    readonly bump: Effect.Effect<Revision, SqlError>;
  }
>()("@mai/server/Revisions") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const current = SqlSchema.findOne({
        Request: Schema.Struct({}),
        Result: RevisionRow,
        execute: () =>
          sql`SELECT revision FROM mai_server_revision WHERE id = 1`,
      });
      const bump = SqlSchema.findOne({
        Request: Schema.Struct({}),
        Result: RevisionRow,
        execute: () =>
          sql`
            UPDATE mai_server_revision
            SET revision = revision + 1
            WHERE id = 1
            RETURNING revision
          `,
      });
      return Revisions.of({
        current: current({}).pipe(
          Effect.map((row) => row.revision),
          Effect.catchTags({
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
          })
        ),
        bump: bump({}).pipe(
          Effect.map((row) => row.revision),
          Effect.catchTags({
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
          })
        ),
      });
    })
  );
}
