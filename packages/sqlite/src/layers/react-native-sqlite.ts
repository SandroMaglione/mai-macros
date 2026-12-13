import * as SqliteClient from "@effect/sql-sqlite-react-native/SqliteClient";
import { Layer } from "effect";

import { SqliteDataLayer } from "./sqlite-data.ts";

export const ReactNativeSqliteLayer = (config: {
  readonly encryptionKey?: string | undefined;
  readonly filename: string;
  readonly location?: string | undefined;
}) => SqliteDataLayer.pipe(Layer.provideMerge(SqliteClient.layer(config)));
