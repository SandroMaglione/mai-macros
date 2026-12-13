import { Context, Schema } from "effect";

import { ApiScope } from "./scopes.ts";

export const CallerKind = Schema.Literals(["session", "token"]).annotate({
  description:
    "session: the owner signed in through GitHub or the development login. token: a named API token.",
});
export type CallerKind = typeof CallerKind.Type;

export const CredentialId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]{8,64}$/)
).pipe(Schema.brand("CredentialId"));
export type CredentialId = typeof CredentialId.Type;

export class Caller extends Schema.Class<Caller>("Caller")({
  id: CredentialId,
  kind: CallerKind,
  name: Schema.String,
  scope: ApiScope,
}) {}

export class CurrentCaller extends Context.Service<CurrentCaller, Caller>()(
  "@mai/api/CurrentCaller"
) {}
