import { Context, Schema } from "effect";
import type { Effect } from "effect";

import type { DataCounts } from "./device-data.ts";

export class ServerDataFailure extends Schema.TaggedError<ServerDataFailure>()(
  "ServerDataFailure",
  { message: Schema.String }
) {}

export class ServerData extends Context.Service<
  ServerData,
  {
    readonly counts: Effect.Effect<DataCounts, ServerDataFailure>;
    readonly replaceAll: (
      backupJson: string
    ) => Effect.Effect<void, ServerDataFailure>;
  }
>()("ServerData") {}
