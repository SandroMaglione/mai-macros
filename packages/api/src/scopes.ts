import { Context, Schema } from "effect";

export const ApiScope = Schema.Literals([
  "read",
  "agent",
  "log",
  "admin",
]).annotate({
  description:
    "What a caller may do. read: every read. agent: read plus adding entries, weights, tracker entries and foods, and editing, deleting or undoing only what the same credential wrote. log: read plus recording and editing entries, weight, tracker entries and foods. admin: everything, including plans, import and tokens.",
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
