import { Context } from "effect";

export interface MaiWorkerBindings {
  readonly DATA: DurableObjectNamespace;
  readonly AUTH_THROTTLE: RateLimit;
  readonly OAUTH_THROTTLE: RateLimit;
}

export class WorkerEnv extends Context.Service<WorkerEnv, MaiWorkerBindings>()(
  "@mai/server/WorkerEnv"
) {}
