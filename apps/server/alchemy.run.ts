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
        OWNER_GITHUB_ACCOUNT_ID: Config.NonEmptyString(
          "OWNER_GITHUB_ACCOUNT_ID"
        ),
        APP_REDIRECT_URI: Config.NonEmptyString("APP_REDIRECT_URI").pipe(
          Config.withDefault("mai://auth")
        ),
        ...(context.dev
          ? { DEV_LOGIN: "true" }
          : {
              GITHUB_CLIENT_ID: Config.NonEmptyString("GITHUB_CLIENT_ID"),
              GITHUB_CLIENT_SECRET: Config.Redacted("GITHUB_CLIENT_SECRET"),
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
