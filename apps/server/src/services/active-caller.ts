import type { Caller } from "@mai/api/caller";
import { Context, Option } from "effect";

export const ActiveCaller = Context.Reference<Option.Option<Caller>>(
  "@mai/server/ActiveCaller",
  { defaultValue: Option.none }
);
