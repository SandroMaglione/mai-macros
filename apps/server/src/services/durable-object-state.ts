import { Context } from "effect";

export class DurableObjectContext extends Context.Service<
  DurableObjectContext,
  DurableObjectState
>()("@mai/server/DurableObjectContext") {}
