import { Backups } from "@mai/nutrition/services/backup";
import { AppDataStoreError } from "@mai/nutrition/services/app-data-store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure((cause) => new AppDataStoreError({ cause }));

export const RemoteBackupsLayer = Layer.effect(
  Backups,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return Backups.of({
      exportToJson: () => remote(client["Backups.exportToJson"]()),
      importFromJson: ({ input }) =>
        remote(client["Backups.importFromJson"](input)),
    });
  })
);
