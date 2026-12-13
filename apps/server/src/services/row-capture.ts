import { Array, Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

export const CaptureTriggerPrefix = "mai_server_capture_";

const IdentifierPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

const _quote = (identifier: string) => `"${identifier}"`;

export interface CapturedTable {
  readonly name: string;
  readonly columns: readonly string[];
  readonly keyColumns: readonly string[];
}

export class RowChange extends Schema.Class<RowChange>("RowChange")({
  seq: Schema.Int,
  activityId: Schema.Int,
  table: Schema.String,
  key: Schema.String,
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
}) {}

const TableRow = Schema.Struct({ name: Schema.String });
const ColumnRow = Schema.Struct({ name: Schema.String, pk: Schema.Int });
const TriggerRow = Schema.Struct({ name: Schema.String });
const JsonRow = Schema.Struct({ row: Schema.String });

const _rowObject = ({
  table,
  alias,
}: {
  readonly table: CapturedTable;
  readonly alias: string;
}) =>
  `json_object(${table.columns
    .map((column) => `'${column}', ${alias}${_quote(column)}`)
    .join(", ")})`;

const _rowKey = ({
  table,
  alias,
}: {
  readonly table: CapturedTable;
  readonly alias: string;
}) =>
  `json_array(${table.keyColumns
    .map((column) => `${alias}${_quote(column)}`)
    .join(", ")})`;

const _keyMatch = (table: CapturedTable) =>
  table.keyColumns
    .map(
      (column, index) => `${_quote(column)} = json_extract(?, '$[${index}]')`
    )
    .join(" AND ");

export const captureTriggers = (table: CapturedTable): readonly string[] => {
  const active = `(SELECT activity_id FROM mai_server_capture WHERE id = 1) IS NOT NULL`;
  const record = ({
    key,
    before,
    after,
  }: {
    readonly key: string;
    readonly before: string;
    readonly after: string;
  }) => `
    INSERT INTO mai_server_row_changes (activity_id, table_name, row_key, before_row, after_row)
    SELECT activity_id, '${table.name}', ${key}, ${before}, ${after}
    FROM mai_server_capture WHERE id = 1;`;
  const newRow = _rowObject({ table, alias: "NEW." });
  const oldRow = _rowObject({ table, alias: "OLD." });
  const name = (event: string) =>
    _quote(`${CaptureTriggerPrefix}${table.name}_${event}`);
  return [
    `CREATE TRIGGER ${name("insert")} AFTER INSERT ON ${_quote(table.name)}
      WHEN ${active}
      BEGIN ${record({ key: _rowKey({ table, alias: "NEW." }), before: "NULL", after: newRow })} END`,
    `CREATE TRIGGER ${name("update")} AFTER UPDATE ON ${_quote(table.name)}
      WHEN ${active} AND ${oldRow} IS NOT ${newRow}
      BEGIN ${record({ key: _rowKey({ table, alias: "OLD." }), before: oldRow, after: newRow })} END`,
    `CREATE TRIGGER ${name("delete")} AFTER DELETE ON ${_quote(table.name)}
      WHEN ${active}
      BEGIN ${record({ key: _rowKey({ table, alias: "OLD." }), before: oldRow, after: "NULL" })} END`,
  ];
};

export const dropCaptureTriggers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const triggers = yield* SqlSchema.findAll({
    Request: Schema.Struct({}),
    Result: TriggerRow,
    execute: () => sql`
      SELECT name FROM sqlite_master
      WHERE type = 'trigger' AND name LIKE ${`${CaptureTriggerPrefix}%`}
    `,
  })({}).pipe(Effect.catchTag("SchemaError", Effect.die));
  yield* Effect.forEach(
    triggers,
    (trigger) => sql.unsafe(`DROP TRIGGER IF EXISTS ${_quote(trigger.name)}`),
    { discard: true }
  );
});

export class RowCapture extends Context.Service<
  RowCapture,
  {
    readonly start: (activityId: number) => Effect.Effect<void, SqlError>;
    readonly stop: Effect.Effect<void, SqlError>;
    readonly changesOf: (
      activityId: number
    ) => Effect.Effect<readonly RowChange[], SqlError>;
    readonly previousChange: (options: {
      readonly table: string;
      readonly key: string;
      readonly seq: number;
    }) => Effect.Effect<Option.Option<RowChange>, SqlError>;
    readonly lifeBefore: (options: {
      readonly table: string;
      readonly key: string;
      readonly seq: number;
    }) => Effect.Effect<readonly RowChange[], SqlError>;
    readonly laterChange: (options: {
      readonly table: string;
      readonly key: string;
      readonly seq: number;
    }) => Effect.Effect<Option.Option<RowChange>, SqlError>;
    readonly currentRow: (options: {
      readonly table: string;
      readonly key: string;
    }) => Effect.Effect<Option.Option<string>, SqlError>;
    readonly restoreRow: (options: {
      readonly table: string;
      readonly key: string;
      readonly row: string | null;
    }) => Effect.Effect<void, SqlError>;
    readonly forget: (activityIds: {
      readonly before: number;
    }) => Effect.Effect<void, SqlError>;
  }
>()("@mai/server/RowCapture") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      const listTables = SqlSchema.findAll({
        Request: Schema.Struct({}),
        Result: TableRow,
        execute: () => sql`
          SELECT name FROM sqlite_master
          WHERE type = 'table'
            AND name NOT LIKE 'mai_server_%'
            AND name NOT LIKE 'sqlite_%'
            AND name NOT LIKE '_cf_%'
            AND name != 'mai_migrations'
          ORDER BY name
        `,
      });
      const listColumns = SqlSchema.findAll({
        Request: Schema.Struct({ table: Schema.String }),
        Result: ColumnRow,
        execute: ({ table }) => sql`
          SELECT name, pk FROM pragma_table_info(${table}) ORDER BY cid
        `,
      });

      const readTables = Effect.gen(function* () {
        const tables = yield* listTables({});
        return yield* Effect.forEach(
          tables.filter((table) => IdentifierPattern.test(table.name)),
          (table) =>
            listColumns({ table: table.name }).pipe(
              Effect.map((columns): CapturedTable => ({
                name: table.name,
                columns: columns
                  .map((column) => column.name)
                  .filter((name) => IdentifierPattern.test(name)),
                keyColumns: columns
                  .filter((column) => column.pk > 0)
                  .toSorted((left, right) => left.pk - right.pk)
                  .map((column) => column.name),
              }))
            )
        );
      }).pipe(Effect.catchTag("SchemaError", Effect.die));

      const captured = yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* dropCaptureTriggers;
          const withKeys = (yield* readTables).filter((table) =>
            Array.isReadonlyArrayNonEmpty(table.keyColumns)
          );
          yield* Effect.forEach(
            withKeys.flatMap(captureTriggers),
            (statement) => sql.unsafe(statement),
            { discard: true }
          );
          yield* sql`UPDATE mai_server_capture SET activity_id = NULL WHERE id = 1`;
          return withKeys;
        })
      );

      const tableNamed = (name: string) =>
        Option.fromNullishOr(
          captured.find((table) => table.name === name)
        ).pipe(
          Option.match({
            onNone: () =>
              Effect.die(`The table ${name} is not captured by the server.`),
            onSome: Effect.succeed,
          })
        );

      const changeColumns = sql.literal(`
        seq, activity_id AS activityId, table_name AS "table",
        row_key AS "key", before_row AS before, after_row AS after
      `);

      const changesOf = SqlSchema.findAll({
        Request: Schema.Int,
        Result: RowChange,
        execute: (activityId) => sql`
          SELECT ${changeColumns} FROM mai_server_row_changes
          WHERE activity_id = ${activityId} ORDER BY seq
        `,
      });
      const previousChange = SqlSchema.findOneOption({
        Request: Schema.Struct({
          table: Schema.String,
          key: Schema.String,
          seq: Schema.Int,
        }),
        Result: RowChange,
        execute: ({ table, key, seq }) => sql`
          SELECT ${changeColumns} FROM mai_server_row_changes
          WHERE table_name = ${table} AND row_key = ${key} AND seq < ${seq}
          ORDER BY seq DESC LIMIT 1
        `,
      });
      const lifeBefore = SqlSchema.findAll({
        Request: Schema.Struct({
          table: Schema.String,
          key: Schema.String,
          seq: Schema.Int,
        }),
        Result: RowChange,
        execute: ({ table, key, seq }) => sql`
          SELECT ${changeColumns} FROM mai_server_row_changes
          WHERE table_name = ${table} AND row_key = ${key} AND seq < ${seq}
            AND seq >= COALESCE((
              SELECT MAX(seq) FROM mai_server_row_changes
              WHERE table_name = ${table} AND row_key = ${key}
                AND seq < ${seq} AND before_row IS NULL
            ), ${seq})
          ORDER BY seq ASC
        `,
      });
      const laterChange = SqlSchema.findOneOption({
        Request: Schema.Struct({
          table: Schema.String,
          key: Schema.String,
          seq: Schema.Int,
        }),
        Result: RowChange,
        execute: ({ table, key, seq }) => sql`
          SELECT ${changeColumns} FROM mai_server_row_changes
          WHERE table_name = ${table} AND row_key = ${key} AND seq > ${seq}
          ORDER BY seq DESC LIMIT 1
        `,
      });

      const currentRow = ({
        table,
        key,
      }: {
        readonly table: string;
        readonly key: string;
      }) =>
        Effect.gen(function* () {
          const captured = yield* tableNamed(table);
          const rows = yield* sql.unsafe(
            `SELECT ${_rowObject({ table: captured, alias: "" })} AS row
             FROM ${_quote(captured.name)} WHERE ${_keyMatch(captured)}`,
            captured.keyColumns.map(() => key)
          );
          const decoded = yield* Schema.decodeUnknownEffect(
            Schema.Array(JsonRow)
          )(rows).pipe(Effect.catchTag("SchemaError", Effect.die));
          return Option.map(Array.head(decoded), (row) => row.row);
        });

      const restoreRow = ({
        table,
        key,
        row,
      }: {
        readonly table: string;
        readonly key: string;
        readonly row: string | null;
      }) =>
        Effect.gen(function* () {
          const captured = yield* tableNamed(table);
          const keyParams = captured.keyColumns.map(() => key);
          if (row === null) {
            yield* sql.unsafe(
              `DELETE FROM ${_quote(captured.name)} WHERE ${_keyMatch(captured)}`,
              keyParams
            );
            return;
          }
          const exists = Option.isSome(yield* currentRow({ table, key }));
          const value = (column: string) => `json_extract(?, '$.${column}')`;
          if (exists) {
            yield* sql.unsafe(
              `UPDATE ${_quote(captured.name)} SET ${captured.columns
                .map((column) => `${_quote(column)} = ${value(column)}`)
                .join(", ")} WHERE ${_keyMatch(captured)}`,
              [...captured.columns.map(() => row), ...keyParams]
            );
            return;
          }
          yield* sql.unsafe(
            `INSERT INTO ${_quote(captured.name)} (${captured.columns
              .map(_quote)
              .join(", ")}) VALUES (${captured.columns.map(value).join(", ")})`,
            captured.columns.map(() => row)
          );
        });

      return RowCapture.of({
        start: (activityId) =>
          sql`UPDATE mai_server_capture SET activity_id = ${activityId} WHERE id = 1`.pipe(
            Effect.asVoid
          ),
        stop: sql`UPDATE mai_server_capture SET activity_id = NULL WHERE id = 1`.pipe(
          Effect.asVoid
        ),
        changesOf: (activityId) =>
          changesOf(activityId).pipe(
            Effect.catchTag("SchemaError", Effect.die)
          ),
        previousChange: (options) =>
          previousChange(options).pipe(
            Effect.catchTag("SchemaError", Effect.die)
          ),
        lifeBefore: (options) =>
          lifeBefore(options).pipe(Effect.catchTag("SchemaError", Effect.die)),
        laterChange: (options) =>
          laterChange(options).pipe(Effect.catchTag("SchemaError", Effect.die)),
        currentRow,
        restoreRow,
        forget: ({ before }) =>
          sql`DELETE FROM mai_server_row_changes WHERE activity_id < ${before}`.pipe(
            Effect.asVoid
          ),
      });
    })
  );
}
