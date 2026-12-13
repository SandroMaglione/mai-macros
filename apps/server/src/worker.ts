import { Context, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { WorkerEnv } from "./worker-env.ts";
import type { MaiWorkerBindings } from "./worker-env.ts";

export { MaiData } from "./data-object.ts";

const OwnerObjectName = "owner";

const DefaultBodyLimitBytes = 1024 * 1024;
const ImportBodyLimitBytes = 32 * 1024 * 1024;

const _json = ({
  status,
  error,
}: {
  readonly status: number;
  readonly error: string;
}) => HttpServerResponse.jsonUnsafe({ error }, { status });

const Forward = HttpRouter.add("*", "/*", (request) =>
  Effect.gen(function* () {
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
    const limit = request.url.startsWith("/sync/import")
      ? ImportBodyLimitBytes
      : DefaultBodyLimitBytes;
    if (length > limit) {
      return _json({ status: 413, error: "payload_too_large" });
    }
    const env = yield* WorkerEnv;
    if (request.url.startsWith("/auth/")) {
      const client = request.headers["cf-connecting-ip"] ?? "unknown";
      const outcome = yield* Effect.promise(() =>
        env.AUTH_THROTTLE.limit({ key: `auth:${client}` })
      );
      if (!outcome.success) {
        return _json({ status: 429, error: "rate_limited" });
      }
    }
    const web = yield* HttpServerRequest.toWeb(request);
    const response = yield* Effect.promise(() =>
      env.DATA.getByName(OwnerObjectName).fetch(web)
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
