import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect";

export const ServerStage = Schema.Literals(["prod", "preview", "dev", "test"]);
export type ServerStage = typeof ServerStage.Type;

const DevLoginStages: readonly ServerStage[] = ["dev", "test"];

const GitHubAccountId = Schema.String.check(Schema.isPattern(/^[0-9]+$/));

export interface GitHubAppConfig {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}

export class ServerConfig extends Context.Service<
  ServerConfig,
  {
    readonly stage: ServerStage;
    readonly ownerGitHubAccountId: string;
    readonly gitHubApp: Option.Option<GitHubAppConfig>;
    readonly appRedirectUri: string;
    readonly devLoginEnabled: boolean;
  }
>()("@mai/server/ServerConfig") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const stage = yield* Config.schema(ServerStage, "MAI_STAGE");
      const ownerGitHubAccountId = yield* Config.schema(
        GitHubAccountId,
        "OWNER_GITHUB_ACCOUNT_ID"
      );
      const clientId = yield* Config.option(
        Config.NonEmptyString("GITHUB_CLIENT_ID")
      );
      const clientSecret = yield* Config.option(
        Config.Redacted("GITHUB_CLIENT_SECRET")
      );
      const appRedirectUri = yield* Config.NonEmptyString(
        "APP_REDIRECT_URI"
      ).pipe(Config.withDefault("mai://auth"));
      const devLogin = yield* Config.Boolean("DEV_LOGIN").pipe(
        Config.withDefault(false)
      );
      return {
        stage,
        ownerGitHubAccountId,
        gitHubApp: Option.zipWith(clientId, clientSecret, (id, secret) => ({
          clientId: id,
          clientSecret: secret,
        })),
        appRedirectUri,
        devLoginEnabled: devLogin && DevLoginStages.includes(stage),
      };
    })
  );
}
