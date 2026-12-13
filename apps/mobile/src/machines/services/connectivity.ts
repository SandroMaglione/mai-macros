import type { ReadOutcome } from "@mai/api/client/read-cache";
import { Context, type Stream } from "effect";

import type { ConnectionStatus } from "./account.ts";

export class Connectivity extends Context.Service<
  Connectivity,
  {
    readonly connection: Stream.Stream<ConnectionStatus>;
    readonly reads: Stream.Stream<ReadOutcome>;
  }
>()("Connectivity") {}
