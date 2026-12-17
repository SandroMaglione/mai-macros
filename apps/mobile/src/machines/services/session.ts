import { Context, Schema } from "effect";
import type { Effect, Redacted, Stream } from "effect";

export const ServerAddress = Schema.Trim.check(
  Schema.isPattern(/^https?:\/\/[^\s/]+(\/[^\s]*)?$/)
);

export type ServerAddress = typeof ServerAddress.Type;

export const SignInFailureReason = Schema.Literals([
  "Offline",
  "Rejected",
  "ServerError",
  "DevelopmentSignInDisabled",
]);

export type SignInFailureReason = typeof SignInFailureReason.Type;

export class SignInFailure extends Schema.TaggedError<SignInFailure>()(
  "SignInFailure",
  { reason: SignInFailureReason, message: Schema.String }
) {}

export class RestoredSession extends Schema.Class<RestoredSession>(
  "RestoredSession"
)({ serverUrl: Schema.String }) {}

export class Session extends Context.Service<
  Session,
  {
    readonly defaultServerUrl: string;
    readonly developmentSignInAvailable: boolean;
    readonly developmentAutoSignIn: boolean;
    readonly restore: Effect.Effect<RestoredSession | null>;
    readonly signInWithOwnerCode: (options: {
      readonly serverUrl: ServerAddress;
      readonly ownerCode: Redacted.Redacted<string>;
    }) => Effect.Effect<void, SignInFailure>;
    readonly signInForDevelopment: (
      serverUrl: ServerAddress
    ) => Effect.Effect<void, SignInFailure>;
    readonly signOut: Effect.Effect<void>;
    readonly expirations: Stream.Stream<void>;
    readonly reportTimeZone: Effect.Effect<void>;
  }
>()("Session") {}
