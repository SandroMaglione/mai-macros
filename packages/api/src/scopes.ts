import { Context, Schema } from "effect";

export const ApiScope = Schema.Literals([
  "read",
  "agent",
  "log",
  "admin",
]).annotate({
  description:
    "What a caller may do. read: every read. agent: read plus everything the owner does in the diary: entries, days, weights, trackers, foods and prices, plans, and undoing any change that can be undone. log: agent plus importing weights and reminder settings. admin: everything, including restoring a backup and tokens.",
});
export type ApiScope = typeof ApiScope.Type;

const scopeRank = {
  read: 0,
  agent: 1,
  log: 2,
  admin: 3,
} satisfies Record<ApiScope, number>;

export const scopeAllows = ({
  granted,
  required,
}: {
  readonly granted: ApiScope;
  readonly required: ApiScope;
}) => scopeRank[granted] >= scopeRank[required];

export const RequiredScope = Context.Reference<ApiScope>(
  "@mai/api/RequiredScope",
  { defaultValue: () => "admin" }
);

export const ServerStateOnly = Context.Reference<boolean>(
  "@mai/api/ServerStateOnly",
  { defaultValue: () => false }
);
