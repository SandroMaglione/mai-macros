import {
  CredentialSummary,
  IssuedCredential,
  OwnerProfile,
} from "@mai/api/http/api";
import { ConnectionSummary } from "@mai/api/http/oauth";
import { ApiScope } from "@mai/api/scopes";
import { Context, Schema } from "effect";
import type { Effect, Stream } from "effect";

export const ConnectionStatus = Schema.Literals([
  "Connecting",
  "Live",
  "Offline",
  "Paused",
]);

export type ConnectionStatus = typeof ConnectionStatus.Type;

export class AccountFailure extends Schema.TaggedError<AccountFailure>()(
  "AccountFailure",
  { message: Schema.String }
) {}

export {
  ApiScope,
  ConnectionSummary,
  CredentialSummary,
  IssuedCredential,
  OwnerProfile,
};

export class Account extends Context.Service<
  Account,
  {
    readonly serverUrl: Effect.Effect<string>;
    readonly profile: Effect.Effect<OwnerProfile, AccountFailure>;
    readonly credentials: Effect.Effect<
      readonly CredentialSummary[],
      AccountFailure
    >;
    readonly createToken: (input: {
      readonly name: string;
      readonly scope: ApiScope;
    }) => Effect.Effect<IssuedCredential, AccountFailure>;
    readonly revoke: (
      credentialId: CredentialSummary["id"]
    ) => Effect.Effect<void, AccountFailure>;
    readonly connectedApps: Effect.Effect<
      readonly ConnectionSummary[],
      AccountFailure
    >;
    readonly disconnectApp: (
      connectionId: ConnectionSummary["id"]
    ) => Effect.Effect<void, AccountFailure>;
    readonly connection: Stream.Stream<ConnectionStatus>;
  }
>()("Account") {}
