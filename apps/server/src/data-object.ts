import { DurableObject } from "cloudflare:workers";
import { Effect } from "effect";
import { HttpRouter } from "effect/http";

import { admit } from "./admission.ts";
import { makeAppLayer } from "./app.ts";
import { DataObjectRouterConfig } from "./limits.ts";
import { AuthFailures } from "./services/auth-failures.ts";

export class MaiData extends DurableObject {
  readonly #web: {
    readonly handler: (request: Request) => Promise<Response>;
  };
  readonly #failures: AuthFailures["Service"];

  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    this.#failures = AuthFailures.make();
    this.#web = HttpRouter.toWebHandler(
      makeAppLayer({ state, env, failures: this.#failures }),
      { disableLogger: true, routerConfig: DataObjectRouterConfig }
    );
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
  }

  override fetch(request: Request): Promise<Response> {
    return Effect.runPromise(
      admit({
        request,
        failures: this.#failures,
        serve: this.#web.handler,
      })
    );
  }

  override webSocketMessage(socket: WebSocket): void {
    socket.close(1003, "This socket only sends revisions.");
  }
}
