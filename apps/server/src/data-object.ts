import { DurableObject } from "cloudflare:workers";
import { HttpRouter } from "effect/http";

import { makeAppLayer } from "./app.ts";

export class MaiData extends DurableObject {
  readonly #web: {
    readonly handler: (request: Request) => Promise<Response>;
  };

  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    this.#web = HttpRouter.toWebHandler(makeAppLayer({ state, env }), {
      disableLogger: true,
    });
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
  }

  override fetch(request: Request): Promise<Response> {
    return this.#web.handler(request);
  }

  override webSocketMessage(socket: WebSocket): void {
    socket.close(1003, "This socket only sends revisions.");
  }
}
