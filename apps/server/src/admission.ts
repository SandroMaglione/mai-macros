import { Effect } from "effect";

import { ClientAddressHeader, bodyLimitFor, readWithin } from "./limits.ts";
import type { AuthFailures } from "./services/auth-failures.ts";

const _errorResponse = (options: {
  readonly status: number;
  readonly error: string;
}) => Response.json({ error: options.error }, { status: options.status });

export const admit = Effect.fn("admit")(function* (options: {
  readonly request: Request;
  readonly failures: AuthFailures["Service"];
  readonly serve: (request: Request) => Promise<Response>;
}) {
  const { request, failures, serve } = options;
  const clientAddress = request.headers.get(ClientAddressHeader) ?? "unknown";
  if (yield* failures.isBlocked(clientAddress)) {
    return _errorResponse({ status: 429, error: "rate_limited" });
  }
  if (request.body === null) {
    return yield* Effect.promise(() => serve(request));
  }
  const limitBytes = bodyLimitFor(new URL(request.url).pathname);
  return yield* readWithin({ stream: request.body, limitBytes }).pipe(
    Effect.flatMap((body) =>
      Effect.promise(() =>
        serve(new Request(request, { method: request.method, body }))
      )
    ),
    Effect.catchTags({
      ByteLimitExceeded: () =>
        Effect.succeed(
          _errorResponse({ status: 413, error: "payload_too_large" })
        ),
      StreamUnreadable: () =>
        Effect.succeed(
          _errorResponse({ status: 400, error: "unreadable_body" })
        ),
    })
  );
});
