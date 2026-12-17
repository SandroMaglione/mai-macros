import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";

import { OwnerCodeHash } from "./owner-code.ts";

export const ServerStage = Schema.Literals(["prod", "preview", "dev", "test"]);
export type ServerStage = typeof ServerStage.Type;

const DevLoginStages: readonly ServerStage[] = ["dev", "test"];

export class ServerConfig extends Context.Service<
  ServerConfig,
  {
    readonly stage: ServerStage;
    readonly ownerCodeHash: Option.Option<Redacted.Redacted<string>>;
    readonly devLoginEnabled: boolean;
  }
>()("@mai/server/ServerConfig") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const stage = yield* Config.schema(ServerStage, "MAI_STAGE");
      const ownerCodeHash = yield* Config.option(
        Config.schema(OwnerCodeHash, "OWNER_CODE_HASH")
      );
      const devLogin = yield* Config.Boolean("DEV_LOGIN").pipe(
        Config.withDefault(false)
      );
      return {
        stage,
        ownerCodeHash: Option.map(ownerCodeHash, (hash) =>
          Redacted.make(hash.toLowerCase())
        ),
        devLoginEnabled: devLogin && DevLoginStages.includes(stage),
      };
    })
  );
}
