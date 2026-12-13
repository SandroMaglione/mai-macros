import { Context, Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { ClientAddressHeader, bodyLimitFor, routePath } from "./limits.ts";
import { hasServerToken, unauthenticatedResponse } from "./unauthenticated.ts";
import { WorkerEnv } from "./worker-env.ts";
import type { MaiWorkerBindings } from "./worker-env.ts";

export { MaiData } from "./data-object.ts";

const OwnerObjectName = "owner";

const _json = ({
  status,
  error,
}: {
  readonly status: number;
  readonly error: string;
}) => HttpServerResponse.jsonUnsafe({ error }, { status });

const Forward = HttpRouter.add("*", "/*", (request) =>
  Effect.gen(function* () {
    const path = HttpServerRequest.toURL(request).pipe(
      Option.map((url) => routePath(url.pathname)),
      Option.getOrElse(() => request.url)
    );
    const declared = request.headers["content-length"];
    if (
      declared === undefined &&
      request.headers["transfer-encoding"] !== undefined
    ) {
      return _json({ status: 411, error: "length_required" });
    }
    const length = Number(declared ?? "0");
    if (!Number.isSafeInteger(length) || length < 0) {
      return _json({ status: 400, error: "invalid_content_length" });
    }
    if (length > bodyLimitFor(path)) {
      return _json({ status: 413, error: "payload_too_large" });
    }
    const env = yield* WorkerEnv;
    const client = request.headers["cf-connecting-ip"] ?? "unknown";
    const authorization = request.headers.authorization;
    const web = yield* HttpServerRequest.toWeb(request);
    if (authorization === undefined || !hasServerToken(authorization)) {
      const outcome = yield* Effect.promise(() =>
        env.AUTH_THROTTLE.limit({ key: `unauthenticated:${client}` })
      );
      if (!outcome.success) {
        return _json({ status: 429, error: "rate_limited" });
      }
      if (authorization !== undefined) {
        return yield* unauthenticatedResponse({
          path,
          method: request.method,
          web,
        });
      }
    }
    const forwarded = new Request(web);
    forwarded.headers.set(ClientAddressHeader, client);
    const response = yield* Effect.promise(() =>
      env.DATA.getByName(OwnerObjectName).fetch(forwarded)
    );
    return HttpServerResponse.raw(response);
  }).pipe(Effect.orDie)
);

const Health = HttpRouter.add(
  "GET",
  "/health",
  HttpServerResponse.jsonUnsafe({ ok: true })
);

const { handler } = HttpRouter.toWebHandler(Layer.mergeAll(Health, Forward), {
  disableLogger: true,
});

export default {
  fetch: (request: Request, env: MaiWorkerBindings) =>
    handler(request, Context.make(WorkerEnv, env)),
};
