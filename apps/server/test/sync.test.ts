import { describe, expect, it } from "@effect/vitest";
import {
  RevisionHeader,
  RevisionState,
  SocketMessage,
} from "@mai/api/http/api";
import { Foods } from "@mai/nutrition/services/foods";
import { Effect, Queue, Schema } from "effect";

import {
  TestServer,
  devLogin,
  gitHubAs,
  issueToken,
  remoteServicesFor,
  requestJson,
  responseBody,
} from "./harness.ts";

const _serverLayer = () =>
  TestServer.layer({ stage: "test", devLogin: true, gitHub: gitHubAs(4242) });

const decodeSocketMessage = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SocketMessage)
);

const _currentRevision = (token: string) =>
  requestJson({
    path: "/sync/revision",
    method: "GET",
    token,
    body: null,
  }).pipe(
    Effect.flatMap(responseBody(RevisionState)),
    Effect.map((state) => state.revision)
  );

const _createFood = (name: string) =>
  Effect.gen(function* () {
    const foods = yield* Foods;
    return yield* foods.create({
      input: {
        name,
        energyKcal: "100",
        proteinGrams: "1",
        carbsGrams: "1",
        fatGrams: "1",
      },
    });
  });

const listFoodNames = Effect.gen(function* () {
  const foods = yield* Foods;
  const listed = yield* foods.list();
  return listed.map((food) => food.name);
});

describe("sync", () => {
  it.effect("bumps the revision on writes and notifies sockets", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const initial = yield* _currentRevision(session);
      expect(initial).toBe(0);
      const server = yield* TestServer;
      const upgrade = yield* server.request({
        path: "/sync/socket",
        method: "GET",
        headers: { upgrade: "websocket", authorization: `Bearer ${session}` },
        body: null,
      });
      expect(upgrade.status).toBe(101);
      const webSocket = yield* Effect.fromNullishOr(upgrade.webSocket);
      const messages = yield* Queue.unbounded<string>();
      webSocket.addEventListener("message", (event) => {
        Queue.offerUnsafe(messages, String(event.data));
      });
      webSocket.accept();
      yield* Effect.addFinalizer(() => Effect.sync(() => webSocket.close()));
      const socket = {
        next: Queue.take(messages).pipe(
          Effect.flatMap(decodeSocketMessage),
          Effect.timeout("5 seconds")
        ),
      };
      expect((yield* socket.next).revision).toBe(0);
      yield* _createFood("Apple").pipe(
        Effect.provide(remoteServicesFor(session))
      );
      expect((yield* socket.next).revision).toBe(1);
      yield* listFoodNames.pipe(Effect.provide(remoteServicesFor(session)));
      const failed = yield* Effect.gen(function* () {
        const foods = yield* Foods;
        return yield* foods
          .get({ input: { foodId: "11111111-1111-4111-8111-111111111111" } })
          .pipe(Effect.flip);
      }).pipe(Effect.provide(remoteServicesFor(session)));
      expect(failed._tag).toBe("FoodNotFound");
      expect(yield* _currentRevision(session)).toBe(1);
      const logger = yield* issueToken({
        session,
        name: "Agent",
        scope: "log",
      });
      yield* _createFood("Pear").pipe(
        Effect.provide(remoteServicesFor(logger.token))
      );
      expect((yield* socket.next).revision).toBe(2);
      expect(yield* _currentRevision(logger.token)).toBe(2);
    }).pipe(Effect.scoped, Effect.provide(_serverLayer()))
  );

  it.effect("closes the socket of a revoked credential", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const reader = yield* issueToken({
        session,
        name: "Watcher",
        scope: "read",
      });
      const server = yield* TestServer;
      const response = yield* server.request({
        path: "/sync/socket",
        method: "GET",
        headers: {
          upgrade: "websocket",
          authorization: `Bearer ${reader.token}`,
        },
        body: null,
      });
      const socket = yield* Effect.fromNullishOr(response.webSocket);
      const closed = yield* Queue.unbounded<number>();
      socket.addEventListener("close", (event) => {
        Queue.offerUnsafe(closed, event.code);
      });
      socket.accept();
      yield* requestJson({
        path: `/owner/tokens/${reader.credential.id}`,
        method: "DELETE",
        token: session,
        body: null,
      });
      expect(yield* Queue.take(closed).pipe(Effect.timeout("5 seconds"))).toBe(
        4001
      );
    }).pipe(Effect.provide(_serverLayer()))
  );

  it.effect("exports a compressed snapshot and imports it elsewhere", () =>
    Effect.gen(function* () {
      const snapshot = yield* Effect.gen(function* () {
        const session = yield* devLogin;
        yield* _createFood("Snapshot food").pipe(
          Effect.provide(remoteServicesFor(session))
        );
        const response = yield* requestJson({
          path: "/sync/snapshot",
          method: "GET",
          token: session,
          body: null,
        });
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/gzip");
        expect(response.headers.get(RevisionHeader)).toBe("1");
        return yield* Effect.promise(() => response.bytes());
      }).pipe(Effect.provide(_serverLayer()));
      expect([snapshot[0], snapshot[1]]).toEqual([0x1f, 0x8b]);

      yield* Effect.gen(function* () {
        const session = yield* devLogin;
        const server = yield* TestServer;
        expect(
          yield* listFoodNames.pipe(Effect.provide(remoteServicesFor(session)))
        ).not.toContain("Snapshot food");
        const imported = yield* server.request({
          path: "/sync/import",
          method: "POST",
          headers: {
            authorization: `Bearer ${session}`,
            "content-type": "application/octet-stream",
          },
          body: snapshot,
        });
        expect(imported.status).toBe(200);
        const state = yield* responseBody(RevisionState)(imported);
        expect(state.revision).toBe(1);
        expect(
          yield* listFoodNames.pipe(Effect.provide(remoteServicesFor(session)))
        ).toContain("Snapshot food");
        const rejected = yield* server.request({
          path: "/sync/import",
          method: "POST",
          headers: {
            authorization: `Bearer ${session}`,
            "content-type": "application/octet-stream",
          },
          body: new TextEncoder().encode("{}"),
        });
        expect(rejected.status).toBe(400);
        expect(yield* _currentRevision(session)).toBe(1);
      }).pipe(Effect.provide(_serverLayer()));
    })
  );
});
