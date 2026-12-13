import { describe, expect, it } from "@effect/vitest";
import { IssuedCredential } from "@mai/api/http/api";
import { Foods } from "@mai/nutrition/services/foods";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect, Schema } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import {
  AuthRateLimit,
  TestServer,
  devLogin,
  gitHubAs,
  issueToken,
  remoteServicesFor,
  requestJson,
  responseBody,
} from "./harness.ts";

const codeVerifier =
  "a-very-long-pkce-code-verifier-for-the-mai-tests-0123456789";

const codeChallenge = Effect.gen(function* () {
  const digest = yield* Digest.Digest;
  const hash = yield* digest.digest(
    Digest.sha256,
    new TextEncoder().encode(codeVerifier)
  );
  return Base64Url.encode(hash);
}).pipe(Effect.provide(Digest.layerWebCrypto));

const ErrorBody = Schema.Struct({ _tag: Schema.String });

const _statusOf = (options: {
  readonly path: string;
  readonly method: string;
  readonly token: string | null;
}) =>
  requestJson({ ...options, body: null }).pipe(
    Effect.map((response) => response.status)
  );

const githubSignIn = Effect.gen(function* () {
  const server = yield* TestServer;
  const challenge = yield* codeChallenge;
  const start = yield* server.request({
    path: `/auth/github/start?code_challenge=${challenge}&code_challenge_method=S256&redirect_uri=${encodeURIComponent("mai://auth")}`,
    method: "GET",
    headers: {},
    body: null,
  });
  expect(start.status).toBe(302);
  const authorize = new URL(start.headers.get("location") ?? "");
  expect(authorize.origin).toBe("https://github.com");
  const state = authorize.searchParams.get("state") ?? "";
  const callback = yield* server.request({
    path: `/auth/github/callback?code=github-code&state=${encodeURIComponent(state)}`,
    method: "GET",
    headers: {},
    body: null,
  });
  expect(callback.status).toBe(302);
  return new URL(callback.headers.get("location") ?? "");
});

const OwnerServer = TestServer.layer({
  stage: "test",
  devLogin: true,
  gitHub: gitHubAs(4242),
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

  it.effect("signs the owner in through GitHub with PKCE", () =>
    Effect.gen(function* () {
      const redirect = yield* githubSignIn;
      expect(redirect.protocol).toBe("mai:");
      const code = redirect.searchParams.get("code") ?? "";
      const wrongVerifier = yield* requestJson({
        path: "/auth/token",
        method: "POST",
        token: null,
        body: {
          code,
          codeVerifier: `${codeVerifier}-wrong`,
          deviceName: "Phone",
        },
      });
      expect(wrongVerifier.status).toBe(401);
      const second = yield* githubSignIn;
      const issued = yield* requestJson({
        path: "/auth/token",
        method: "POST",
        token: null,
        body: {
          code: second.searchParams.get("code") ?? "",
          codeVerifier,
          deviceName: "Phone",
        },
      }).pipe(Effect.flatMap(responseBody(IssuedCredential)));
      expect(issued.credential.kind).toBe("session");
      const replay = yield* requestJson({
        path: "/auth/token",
        method: "POST",
        token: null,
        body: {
          code: second.searchParams.get("code") ?? "",
          codeVerifier,
          deviceName: "Phone",
        },
      });
      expect(replay.status).toBe(401);
      expect(
        yield* _statusOf({
          path: "/sync/revision",
          method: "GET",
          token: issued.token,
        })
      ).toBe(200);
    }).pipe(Effect.provide(OwnerServer))
  );

  it.effect("refuses a GitHub account that is not the owner", () =>
    Effect.gen(function* () {
      const redirect = yield* githubSignIn;
      expect(redirect.searchParams.get("error")).toBe("access_denied");
      expect(redirect.searchParams.get("code")).toBeNull();
    }).pipe(
      Effect.provide(
        TestServer.layer({ stage: "test", devLogin: true, gitHub: gitHubAs(1) })
      )
    )
  );

  it.effect("refuses an unknown redirect target", () =>
    Effect.gen(function* () {
      const challenge = yield* codeChallenge;
      const server = yield* TestServer;
      const start = yield* server.request({
        path: `/auth/github/start?code_challenge=${challenge}&code_challenge_method=S256&redirect_uri=${encodeURIComponent("https://evil.example/cb")}`,
        method: "GET",
        headers: {},
        body: null,
      });
      expect(start.status).toBe(400);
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
        requiredScope: "log",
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
          requestJson({
            path: "/auth/token",
            method: "POST",
            token: null,
            body: { code: "x", codeVerifier, deviceName: "Phone" },
          }).pipe(Effect.map((response) => response.status))
      );
      expect(statuses).toContain(429);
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
          gitHub: gitHubAs(4242),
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
          gitHub: gitHubAs(4242),
        })
      )
    )
  );
});
