import { fileURLToPath } from "node:url";

import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { AlchemyContext } from "alchemy/AlchemyContext";
import { Stage } from "alchemy/Stage";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { OwnerCodeHash } from "./src/owner-code.ts";

const DeployedStages = ["prod", "preview"];

const StackState = Layer.unwrap(
  Effect.gen(function* () {
    const context = yield* AlchemyContext;
    const stage = yield* Stage;
    if (context.dev) {
      return Alchemy.localState();
    }
    if (!DeployedStages.includes(stage)) {
      return yield* Effect.die(
        `The Mai server deploys only the ${DeployedStages.join(" and ")} stages, not "${stage}".`
      );
    }
    return Cloudflare.state();
  })
);

export default Alchemy.Stack(
  "mai-server",
  {
    providers: Cloudflare.providers(),
    state: StackState,
  },
  Effect.gen(function* () {
    const stage = yield* Stage;
    const context = yield* AlchemyContext;
    const expoAccessToken = yield* Config.option(
      Config.Redacted("EXPO_ACCESS_TOKEN")
    );
    const oauthRedirectUris = yield* Config.option(
      Config.NonEmptyString("OAUTH_REDIRECT_URIS")
    );
    const ownerCodeHash = Option.filter(
      yield* Config.option(Config.Redacted("OWNER_CODE_HASH")),
      (hash) => Redacted.value(hash).trim() !== ""
    );
    if (
      Option.isSome(ownerCodeHash) &&
      !Schema.is(OwnerCodeHash)(Redacted.value(ownerCodeHash.value).trim())
    ) {
      return yield* Effect.die(
        "OWNER_CODE_HASH must be the 64 hex characters the owner-code script wrote. Run `pnpm --filter @mai/server owner-code --rotate` to make a new code."
      );
    }
    if (Option.isNone(ownerCodeHash) && !context.dev) {
      return yield* Effect.die(
        "OWNER_CODE_HASH is missing. Run `pnpm --filter @mai/server owner-code` once, keep the code it prints, and deploy again. The hash is in apps/server/.env."
      );
    }
    const api = yield* Cloudflare.Worker("Api", {
      main: fileURLToPath(new URL("./src/worker.ts", import.meta.url)),
      compatibility: { date: "2026-11-17", flags: ["nodejs_compat"] },
      env: {
        DATA: Cloudflare.DurableObject("MaiData"),
        AUTH_THROTTLE: Cloudflare.RateLimit("AUTH_THROTTLE", {
          namespaceId: 760301,
          simple: { limit: 20, period: 60 },
        }),
        OAUTH_THROTTLE: Cloudflare.RateLimit("OAUTH_THROTTLE", {
          namespaceId: 760302,
          simple: { limit: 60, period: 60 },
        }),
        MAI_STAGE: context.dev ? "dev" : stage,
        ...(context.dev ? { DEV_LOGIN: "true" } : {}),
        ...Option.match(ownerCodeHash, {
          onNone: () => ({}),
          onSome: (hash) => ({
            OWNER_CODE_HASH: Redacted.make(
              Redacted.value(hash).trim().toLowerCase()
            ),
          }),
        }),
        ...Option.match(oauthRedirectUris, {
          onNone: () => ({}),
          onSome: (uris) => ({ OAUTH_REDIRECT_URIS: uris }),
        }),
        ...Option.match(
          Option.filter(
            expoAccessToken,
            (token) => Redacted.value(token).trim() !== ""
          ),
          {
            onNone: () => ({}),
            onSome: (token) => ({ EXPO_ACCESS_TOKEN: token }),
          }
        ),
      },
      dev: { port: 8787 },
    });
    return { url: api.url };
  })
);
