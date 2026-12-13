import { Context, Schema } from "effect";

export const ApiScope = Schema.Literals(["read", "log", "admin"]).annotate({
  description:
    "What a caller may do. read: every read. log: read plus recording entries, weight, water, events and foods. admin: everything, including plans, import and tokens.",
});
export type ApiScope = typeof ApiScope.Type;

const scopeRank = {
  read: 0,
  log: 1,
  admin: 2,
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
