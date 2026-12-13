import { Config, Context, Effect, Layer, Option } from "effect";

export const DefaultRedirectUris: readonly string[] = [
  "https://claude.ai/api/mcp/auth_callback",
];

const LoopbackHosts: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

const _parseUrl = (value: string) =>
  URL.canParse(value) ? Option.some(new URL(value)) : Option.none();

export const isLoopbackRedirect = (uri: string) =>
  Option.match(_parseUrl(uri), {
    onNone: () => false,
    onSome: (url) =>
      url.protocol === "http:" &&
      LoopbackHosts.includes(url.hostname) &&
      url.username === "" &&
      url.password === "" &&
      url.hash === "",
  });

export class OAuthConfig extends Context.Service<
  OAuthConfig,
  {
    readonly allowedRedirectUris: readonly string[];
    readonly redirectAllowed: (uri: string) => boolean;
  }
>()("@mai/server/OAuthConfig") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const configured = yield* Config.option(
        Config.NonEmptyString("OAUTH_REDIRECT_URIS")
      );
      const allowedRedirectUris = Option.match(configured, {
        onNone: () => DefaultRedirectUris,
        onSome: (value) =>
          value
            .split(",")
            .map((uri) => uri.trim())
            .filter(
              (uri) =>
                uri !== "" &&
                Option.match(_parseUrl(uri), {
                  onNone: () => false,
                  onSome: (url) => url.protocol === "https:" && url.hash === "",
                })
            ),
      });
      return {
        allowedRedirectUris,
        redirectAllowed: (uri: string) =>
          allowedRedirectUris.includes(uri) || isLoopbackRedirect(uri),
      };
    })
  );
}
