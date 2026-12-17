import { Context, Schema } from "effect";

import { ApiScope } from "./scopes.ts";

export const CallerKind = Schema.Literals([
  "session",
  "token",
  "connection",
]).annotate({
  description:
    "session: the owner signed in with the owner code or the development login. token: a named API token. connection: an MCP client the owner approved through OAuth, such as Claude; its id is the connection's id, which stays the same across token refreshes.",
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
