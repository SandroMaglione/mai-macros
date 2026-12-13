import { DurableObject } from "cloudflare:workers";
import { Effect } from "effect";
import type { Clock } from "effect";

import { admit } from "./admission.ts";
import { makeApp } from "./app.ts";
import type { AlarmClock } from "./services/alarms.ts";
import { AuthFailures } from "./services/auth-failures.ts";

export class MaiData extends DurableObject {
  readonly #app: ReturnType<typeof makeApp>;
  readonly #failures: AuthFailures["Service"];

  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    this.#failures = AuthFailures.make();
    this.#app = makeApp({
      state,
      env,
      alarms: this.alarmClock(state),
      failures: this.#failures,
      clock: this.clock(),
    });
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
  }

  protected clock(): Clock.Clock | undefined {
    return undefined;
  }

  protected alarmClock(state: DurableObjectState): AlarmClock {
    return {
      set: (delayMillis) => state.storage.setAlarm(Date.now() + delayMillis),
      clear: () => state.storage.deleteAlarm(),
    };
  }

  override fetch(request: Request): Promise<Response> {
    return Effect.runPromise(
      admit({
        request,
        failures: this.#failures,
        serve: this.#app.handler,
      })
    );
  }

  override alarm(): Promise<void> {
    return this.#app.alarm();
  }

  override webSocketMessage(socket: WebSocket): void {
    socket.close(1003, "This socket only sends revisions.");
  }
}
