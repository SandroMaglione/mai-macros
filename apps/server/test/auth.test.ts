import { describe, expect, it } from "@effect/vitest";
import { IssuedCredential } from "@mai/api/http/api";
import { Foods } from "@mai/nutrition/services/foods";
import { MealPlans } from "@mai/nutrition/services/meal-plans";
import { Effect, Schema } from "effect";
import type { Scope } from "effect";
import { Request as MiniflareRequest } from "miniflare";
import type { Response as MiniflareResponse } from "miniflare";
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
import { AuthFailureLimit } from "../src/services/auth-failures.ts";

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

const LoginCookie = "__Host-mai-login";

const startSignIn = Effect.gen(function* () {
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
  const setCookie = start.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0] ?? "";
  expect(cookie.startsWith(`${LoginCookie}=`)).toBe(true);
  return {
    state: authorize.searchParams.get("state") ?? "",
    cookie,
    setCookie,
  };
});

const _githubCallback = (options: {
  readonly state: string;
  readonly cookie: string | null;
}) =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    return yield* server.request({
      path: `/auth/github/callback?code=github-code&state=${encodeURIComponent(options.state)}`,
      method: "GET",
      headers: options.cookie === null ? {} : { cookie: options.cookie },
      body: null,
    });
  });

const githubSignIn = Effect.gen(function* () {
  const started = yield* startSignIn;
  const callback = yield* _githubCallback(started);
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

  it.effect("binds the GitHub sign-in to the browser that started it", () =>
    Effect.gen(function* () {
      const attacker = yield* startSignIn;
      const attributes = attacker.setCookie
        .split(";")
        .map((part) => part.trim().toLowerCase());
      expect(attributes).toEqual(
        expect.arrayContaining(["path=/", "secure", "httponly", "samesite=lax"])
      );
      expect(attributes.some((part) => part.startsWith("domain="))).toBe(false);
      const ownerBrowser = yield* _githubCallback({
        state: attacker.state,
        cookie: null,
      });
      expect(ownerBrowser.status).toBe(400);
      expect(ownerBrowser.headers.get("location")).toBeNull();
      const other = yield* startSignIn;
      const otherBrowser = yield* _githubCallback({
        state: attacker.state,
        cookie: other.cookie,
      });
      expect(otherBrowser.status).toBe(400);
      expect(otherBrowser.headers.get("location")).toBeNull();
      const starter = yield* _githubCallback(attacker);
      expect(starter.status).toBe(302);
      const redirect = new URL(starter.headers.get("location") ?? "");
      expect(redirect.protocol).toBe("mai:");
      expect(redirect.searchParams.get("code")).not.toBeNull();
      expect(starter.headers.get("set-cookie")).toContain(`${LoginCookie}=;`);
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

  it.effect("rate limits sign-in under any spelling of its path", () =>
    Effect.gen(function* () {
      const variants = ["/Auth/token", "//auth/token", "/%61uth/token"];
      const send = (path: string) =>
        _rawStatus({
          path,
          method: "POST",
          headers: { "content-type": "application/json" },
          body: `{"code":"x","codeVerifier":"${codeVerifier}","deviceName":"Phone"}`,
        });
      const first = yield* Effect.forEach(variants, send);
      expect(first).toEqual([404, 404, 404]);
      const statuses = yield* _repeat({
        times: AuthRateLimit + 5,
        effect: send("/Auth/token"),
      });
      expect(statuses).toContain(429);
      expect(statuses).not.toContain(401);
      expect(yield* Effect.forEach(variants, send)).toEqual([429, 429, 429]);
      expect(yield* send("/auth/token")).toBe(429);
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
          path: "/auth/github/start",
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
          gitHub: gitHubAs(4242),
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
