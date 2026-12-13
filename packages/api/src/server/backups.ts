import { Backups } from "@mai/nutrition/services/backup";
import { Effect } from "effect";

import { BackupsRpcs } from "../rpc/backups.ts";

export const BackupsHandlers = BackupsRpcs.toLayer(
  Effect.gen(function* () {
    const backups = yield* Backups;
    return BackupsRpcs.of({
      "Backups.exportToJson": () => backups.exportToJson(),
      "Backups.importFromJson": (input) => backups.importFromJson({ input }),
    });
  })
);
