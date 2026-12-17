import { describe, expect, it } from "@effect/vitest";
import { IssuedCredential } from "@mai/api/http/api";
import { Foods } from "@mai/nutrition/services/foods";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect, Schema } from "effect";
import type { Scope } from "effect";
import { Request as MiniflareRequest } from "miniflare";
import type { Response as MiniflareResponse } from "miniflare";

import {
  AuthRateLimit,
  TestOwnerCode,
  TestServer,
  devLogin,
  issueToken,
  ownerObject,
  remoteServicesFor,
  requestJson,
  responseBody,
} from "./harness.ts";
import { AuthFailureLimit } from "../src/services/auth-failures.ts";

const ErrorBody = Schema.Struct({ _tag: Schema.String });

const WellFormedUnknownToken =
  "mai_00000000000000000000_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const FetchableStub = Schema.Struct({
  fetch: Schema.declare(
    (
      value: unknown
    ): value is (request: MiniflareRequest) => Promise<MiniflareResponse> =>
      typeof value === "function"
  ),
});

const _rawStatus = (options: {
  readonly path: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | null;
}): Effect.Effect<number, never, TestServer> =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    const response = yield* server.request(options);
    return response.status;
  });

const _repeat = <A, E, R>(options: {
  readonly times: number;
  readonly effect: Effect.Effect<A, E, R>;
}): Effect.Effect<A[], E, R | Scope.Scope> =>
  Effect.forEach(
    Array.from({ length: options.times }, (_, index) => index),
    () => options.effect
  );

const _statusOf = (options: {
  readonly path: string;
  readonly method: string;
  readonly token: string | null;
}) =>
  requestJson({ ...options, body: null }).pipe(
    Effect.map((response) => response.status)
  );

const _ownerCodeSignIn = (code: string) =>
  requestJson({
    path: "/auth/owner-code",
    method: "POST",
    token: null,
    body: { code, deviceName: "Phone" },
  });

const OwnerServer = TestServer.layer({
  stage: "test",
  devLogin: true,
});

describe("authentication", () => {
  it.effect("refuses requests without a valid token", () =>
    Effect.gen(function* () {
      expect(
        yield* _statusOf({ path: "/sync/revision", method: "GET", token: null })
      ).toBe(401);
      expect(
        yield* _statusOf({
          path: "/sync/revision",
          method: "GET",
          token:
            "mai_00000000000000000000_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        })
      ).toBe(401);
      const failure = yield* Effect.gen(function* () {
        const foods = yield* Foods;
        return yield* foods.list().pipe(Effect.flip);
      }).pipe(Effect.provide(remoteServicesFor("not-a-token")));
      expect(failure._tag).toBe("NutritionStoreError");
      expect(failure.cause).toMatchObject({ _tag: "Unauthenticated" });
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("signs the owner in with the owner code", () =>
    Effect.gen(function* () {
      const issued = yield* _ownerCodeSignIn(TestOwnerCode).pipe(
        Effect.flatMap(responseBody(IssuedCredential))
      );
      expect(issued.credential.kind).toBe("session");
      expect(issued.credential.scope).toBe("admin");
      expect(issued.credential.expiresAt).toBeNull();
      expect(issued.token).toMatch(/^mai_/);
      expect(
        yield* _statusOf({
          path: "/sync/revision",
          method: "GET",
          token: issued.token,
        })
      ).toBe(200);
      const typed = yield* _ownerCodeSignIn(
        ` ${TestOwnerCode.replaceAll("-", "").toLowerCase().replaceAll("0", "o")} `
      );
      expect(typed.status).toBe(200);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("refuses a wrong owner code and counts it as a failure", () =>
    Effect.gen(function* () {
      const wrong = yield* _ownerCodeSignIn(
        "7K3M-Q9XD-4HTP-W2RB-6NYC-8FGJ-5VZB"
      );
      expect(wrong.status).toBe(401);
      expect((yield* responseBody(ErrorBody)(wrong))._tag).toBe(
        "Unauthenticated"
      );
      const empty = yield* _ownerCodeSignIn("");
      expect(empty.status).toBe(401);
      expect((yield* responseBody(ErrorBody)(empty))._tag).toBe(
        "Unauthenticated"
      );
      const statuses = yield* _repeat({
        times: AuthFailureLimit - 2,
        effect: _ownerCodeSignIn("not-the-code").pipe(
          Effect.map((response) => response.status)
        ),
      });
      expect(statuses).toEqual(statuses.map(() => 401));
      expect((yield* _ownerCodeSignIn(TestOwnerCode)).status).toBe(429);
    }).pipe(Effect.scoped, Effect.provide(OwnerServer))
  );

  it.effect("refuses every owner code when none is configured", () =>
    Effect.gen(function* () {
      const response = yield* _ownerCodeSignIn(TestOwnerCode);
      expect(response.status).toBe(401);
    }).pipe(
      Effect.provide(
        TestServer.layer({
          stage: "prod",
          devLogin: false,
          ownerCodeHash: null,
        })
      )
    )
  );

  it.effect("keeps a session signed in until it is revoked", () =>
    Effect.gen(function* () {
      const owner = yield* ownerObject;
      const issued = yield* _ownerCodeSignIn(TestOwnerCode).pipe(
        Effect.flatMap(responseBody(IssuedCredential))
      );
      const other = yield* _ownerCodeSignIn(TestOwnerCode).pipe(
        Effect.flatMap(responseBody(IssuedCredential))
      );
      yield* owner.setNow(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000);
      expect(
        yield* _statusOf({
          path: "/owner/me",
          method: "GET",
          token: issued.token,
        })
      ).toBe(200);
      expect(
        yield* _statusOf({
          path: `/owner/tokens/${issued.credential.id}`,
          method: "DELETE",
          token: other.token,
        })
      ).toBe(204);
      expect(
        yield* _statusOf({
          path: "/owner/me",
          method: "GET",
          token: issued.token,
        })
      ).toBe(401);
      expect(
        yield* _statusOf({
          path: "/auth/logout",
          method: "POST",
          token: other.token,
        })
      ).toBe(204);
      expect(
        yield* _statusOf({
          path: "/owner/me",
          method: "GET",
          token: other.token,
        })
      ).toBe(401);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("stops accepting a revoked token", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const token = yield* issueToken({
        session,
        name: "Agent",
        scope: "read",
      });
      expect(
        yield* _statusOf({
          path: "/sync/revision",
          method: "GET",
          token: token.token,
        })
      ).toBe(200);
      expect(
        yield* _statusOf({
          path: `/owner/tokens/${token.credential.id}`,
          method: "DELETE",
          token: session,
        })
      ).toBe(204);
      expect(
        yield* _statusOf({
          path: "/sync/revision",
          method: "GET",
          token: token.token,
        })
      ).toBe(401);
      expect(
        yield* _statusOf({
          path: `/owner/tokens/${token.credential.id}`,
          method: "DELETE",
          token: session,
        })
      ).toBe(404);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("enforces token scopes", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const reader = yield* issueToken({
        session,
        name: "Reader",
        scope: "read",
      });
      const logger = yield* issueToken({
        session,
        name: "Logger",
        scope: "log",
      });
      const food = {
        input: {
          name: "Rice",
          energyKcal: "130",
          proteinGrams: "2.7",
          carbsGrams: "28",
          fatGrams: "0.3",
        },
      };
      const readerWrite = yield* Effect.gen(function* () {
        const foods = yield* Foods;
        yield* foods.list();
        return yield* foods.create(food).pipe(Effect.flip);
      }).pipe(Effect.provide(remoteServicesFor(reader.token)));
      expect(readerWrite.cause).toMatchObject({
        _tag: "Forbidden",
        requiredScope: "agent",
      });
      const loggerPlan = yield* Effect.gen(function* () {
        const foods = yield* Foods;
        const mealPlans = yield* MealPlans;
        yield* foods.create(food);
        return yield* mealPlans
          .create({
            input: {
              name: "Cut",
              meals: [{ name: "Lunch" }],
              proteinTargetGrams: "1",
              carbsTargetGrams: "1",
              fatTargetGrams: "1",
            },
          })
          .pipe(Effect.flip);
      }).pipe(Effect.provide(remoteServicesFor(logger.token)));
      expect(loggerPlan.cause).toMatchObject({
        _tag: "Forbidden",
        requiredScope: "admin",
      });
      const admin = yield* issueToken({
        session,
        name: "Admin",
        scope: "admin",
      });
      const tokenManagement = yield* requestJson({
        path: "/owner/tokens",
        method: "POST",
        token: admin.token,
        body: { name: "Escalation", scope: "admin" },
      });
      expect(tokenManagement.status).toBe(403);
      const body = yield* responseBody(ErrorBody)(tokenManagement);
      expect(body._tag).toBe("Forbidden");
      expect(
        yield* _statusOf({
          path: "/sync/import",
          method: "POST",
          token: logger.token,
        })
      ).toBe(403);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("rate limits the sign-in endpoints", () =>
    Effect.gen(function* () {
      const statuses = yield* Effect.forEach(
        Array.from({ length: AuthRateLimit + 5 }, (_, index) => index),
        () =>
          _ownerCodeSignIn("x").pipe(Effect.map((response) => response.status))
      );
      expect(statuses).toContain(429);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("rate limits sign-in under any spelling of its path", () =>
    Effect.gen(function* () {
      const variants = [
        "/Auth/owner-code",
        "//auth/owner-code",
        "/%61uth/owner-code",
      ];
      const send = (path: string) =>
        _rawStatus({
          path,
          method: "POST",
          headers: { "content-type": "application/json" },
          body: `{"code":"x","deviceName":"Phone"}`,
        });
      const first = yield* Effect.forEach(variants, send);
      expect(first).toEqual([404, 404, 404]);
      const statuses = yield* _repeat({
        times: AuthRateLimit + 5,
        effect: send("/Auth/owner-code"),
      });
      expect(statuses).toContain(429);
      expect(statuses).not.toContain(401);
      expect(yield* Effect.forEach(variants, send)).toEqual([429, 429, 429]);
      expect(yield* send("/auth/owner-code")).toBe(429);
    }).pipe(Effect.scoped, Effect.provide(OwnerServer))
  );

  it.effect("limits unauthenticated requests on every path", () =>
    Effect.gen(function* () {
      const statuses = yield* _repeat({
        times: AuthRateLimit + 5,
        effect: _rawStatus({
          path: "/sync/revision",
          method: "GET",
          headers: {},
          body: null,
        }),
      });
      expect(statuses[0]).toBe(401);
      expect(statuses).toContain(429);
    }).pipe(Effect.scoped, Effect.provide(OwnerServer))
  );

  it.effect("limits sign-in paths whatever bearer the request carries", () =>
    Effect.gen(function* () {
      const statuses = yield* _repeat({
        times: AuthRateLimit + 5,
        effect: _rawStatus({
          path: "/auth/owner-code",
          method: "GET",
          headers: {
            authorization: `Bearer mai_${"0".repeat(20)}_${"A".repeat(43)}`,
          },
          body: null,
        }),
      });
      expect(statuses[0]).not.toBe(429);
      expect(statuses).toContain(429);
    }).pipe(Effect.scoped, Effect.provide(OwnerServer))
  );

  it.effect("answers a token without the server's format in the Worker", () =>
    Effect.gen(function* () {
      expect(
        yield* _rawStatus({
          path: "/not-a-route",
          method: "GET",
          headers: { authorization: "Bearer junk" },
          body: null,
        })
      ).toBe(401);
      expect(
        yield* _rawStatus({
          path: "/rpc",
          method: "POST",
          headers: {
            authorization: "Bearer junk",
            "content-type": "application/json",
          },
          body: "[1,2",
        })
      ).toBe(401);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("blocks an address after repeated failed authentications", () =>
    Effect.gen(function* () {
      const failing = _rawStatus({
        path: "/sync/revision",
        method: "GET",
        headers: { authorization: `Bearer ${WellFormedUnknownToken}` },
        body: null,
      });
      const statuses = yield* _repeat({
        times: AuthFailureLimit,
        effect: failing,
      });
      expect(statuses).toEqual(statuses.map(() => 401));
      expect(yield* failing).toBe(429);
      expect(
        yield* _rawStatus({
          path: "/rpc",
          method: "POST",
          headers: {
            authorization: `Bearer ${WellFormedUnknownToken}`,
            "content-type": "application/json",
          },
          body: "x".repeat(512 * 1024),
        })
      ).toBe(429);
    }).pipe(Effect.scoped, Effect.provide(OwnerServer))
  );

  it.effect("caps request bodies inside the Durable Object", () =>
    Effect.gen(function* () {
      const server = yield* TestServer;
      const session = yield* devLogin;
      const namespace = yield* Effect.promise(() =>
        server.miniflare.getDurableObjectNamespace("DATA")
      );
      const stub = yield* Schema.decodeUnknownEffect(FetchableStub)(
        namespace.getByName("owner")
      );
      const chunk = new TextEncoder().encode("x".repeat(64 * 1024));
      const withoutLength = new Blob(
        Array.from({ length: 1024 / 64 + 1 }, () => chunk)
      ).stream();
      const response = yield* Effect.promise(() =>
        stub.fetch(
          new MiniflareRequest("http://mai.test/rpc", {
            method: "POST",
            headers: {
              authorization: `Bearer ${session}`,
              "content-type": "application/json",
            },
            body: withoutLength,
            duplex: "half",
          })
        )
      );
      expect(response.status).toBe(413);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("bounds request sizes", () =>
    Effect.gen(function* () {
      const server = yield* TestServer;
      const session = yield* devLogin;
      const tooLarge = yield* server.request({
        path: "/rpc",
        method: "POST",
        headers: {
          authorization: `Bearer ${session}`,
          "content-type": "application/json",
        },
        body: "x".repeat(1024 * 1024 + 1),
      });
      expect(tooLarge.status).toBe(413);
    }).pipe(Effect.provide(OwnerServer))
  );
});

describe("development login", () => {
  it.effect("is refused in the preview stage even when enabled", () =>
    Effect.gen(function* () {
      const response = yield* requestJson({
        path: "/auth/dev-login",
        method: "POST",
        token: null,
        body: { deviceName: "Laptop" },
      });
      expect(response.status).toBe(403);
      const body = yield* responseBody(ErrorBody)(response);
      expect(body._tag).toBe("DevLoginDisabled");
    }).pipe(
      Effect.provide(
        TestServer.layer({
          stage: "preview",
          devLogin: true,
        })
      )
    )
  );

  it.effect("is refused in the prod stage even when enabled", () =>
    Effect.gen(function* () {
      const response = yield* requestJson({
        path: "/auth/dev-login",
        method: "POST",
        token: null,
        body: { deviceName: "Laptop" },
      });
      expect(response.status).toBe(403);
      const body = yield* responseBody(ErrorBody)(response);
      expect(body._tag).toBe("DevLoginDisabled");
    }).pipe(
      Effect.provide(
        TestServer.layer({
          stage: "prod",
          devLogin: true,
        })
      )
    )
  );

  it.effect("is refused when not enabled", () =>
    Effect.gen(function* () {
      const response = yield* requestJson({
        path: "/auth/dev-login",
        method: "POST",
        token: null,
        body: { deviceName: "Laptop" },
      });
      expect(response.status).toBe(403);
    }).pipe(
      Effect.provide(
        TestServer.layer({
          stage: "test",
          devLogin: false,
        })
      )
    )
  );
});
