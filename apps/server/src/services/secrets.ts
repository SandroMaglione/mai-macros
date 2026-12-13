import { Context, Effect, Layer } from "effect";
import { Digest, Mac, SecureRandom } from "effect/crypto";
import { Base64Url, Hex } from "effect/encoding";

export class Secrets extends Context.Service<
  Secrets,
  {
    readonly identifier: Effect.Effect<string>;
    readonly secret: Effect.Effect<string>;
    readonly hash: (value: string) => Effect.Effect<string>;
    readonly matches: (options: {
      readonly value: string;
      readonly hash: string;
    }) => Effect.Effect<boolean>;
    readonly pkceChallenge: (verifier: string) => Effect.Effect<string>;
  }
>()("@mai/server/Secrets") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;
      const encoder = new TextEncoder();
      const sha256 = (value: string) =>
        digest.digest(Digest.sha256, encoder.encode(value));
      return Secrets.of({
        identifier: random.randomBytes(10).pipe(Effect.map(Hex.encode)),
        secret: random.randomBytes(32).pipe(Effect.map(Base64Url.encode)),
        hash: (value) => sha256(value).pipe(Effect.map(Hex.encode)),
        matches: ({ value, hash }) =>
          sha256(value).pipe(
            Effect.map((actual) =>
              Mac.timingSafeEqual(
                encoder.encode(Hex.encode(actual)),
                encoder.encode(hash)
              )
            )
          ),
        pkceChallenge: (verifier) =>
          sha256(verifier).pipe(Effect.map(Base64Url.encode)),
      });
    })
  );
}
