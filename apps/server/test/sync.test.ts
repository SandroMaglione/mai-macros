import { describe, expect, it } from "@effect/vitest";
import {
  OwnerProfile,
  RevisionHeader,
  RevisionState,
  SocketMessage,
} from "@mai/api/http/api";
import { Foods } from "@mai/nutrition/services/foods";
import { Effect, Queue, Schema } from "effect";
import type { Scope } from "effect";

import { MaxSocketsPerCredential } from "../src/limits.ts";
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

const ExpiringStub = Schema.Struct({
  expireCredential: Schema.declare(
    (value: unknown): value is (id: string) => Promise<unknown> =>
      typeof value === "function"
  ),
});

interface OpenSocket {
  readonly messages: Queue.Queue<string>;
  readonly closed: Queue.Queue<number>;
}

const _openSocket = (
  token: string
): Effect.Effect<OpenSocket, unknown, TestServer | Scope.Scope> =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    const upgrade = yield* server.request({
      path: "/sync/socket",
      method: "GET",
      headers: { upgrade: "websocket", authorization: `Bearer ${token}` },
      body: null,
    });
    expect(upgrade.status).toBe(101);
    const webSocket = yield* Effect.fromNullishOr(upgrade.webSocket);
    const messages = yield* Queue.unbounded<string>();
    const closed = yield* Queue.unbounded<number>();
    webSocket.addEventListener("message", (event) => {
      Queue.offerUnsafe(messages, String(event.data));
    });
    webSocket.addEventListener("close", (event) => {
      Queue.offerUnsafe(closed, event.code);
    });
    webSocket.accept();
    yield* Effect.addFinalizer(() => Effect.sync(() => webSocket.close()));
    return { messages, closed };
  });

const _nextRevision = (socket: OpenSocket) =>
  Queue.take(socket.messages).pipe(
    Effect.flatMap(decodeSocketMessage),
    Effect.map((message) => message.revision),
    Effect.timeout("5 seconds")
  );

const ImportRejectedBody = Schema.Struct({
  _tag: Schema.String,
  message: Schema.String,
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

  it.effect(
    "closes the socket of an expired session instead of sending it revisions",
    () =>
      Effect.gen(function* () {
        const watcher = yield* devLogin;
        const writer = yield* devLogin;
        const watcherId = yield* requestJson({
          path: "/owner/me",
          method: "GET",
          token: watcher,
          body: null,
        }).pipe(
          Effect.flatMap(responseBody(OwnerProfile)),
          Effect.map((profile) => profile.caller.id)
        );
        const socket = yield* _openSocket(watcher);
        expect(yield* _nextRevision(socket)).toBe(0);
        const server = yield* TestServer;
        const namespace = yield* Effect.promise(() =>
          server.miniflare.getDurableObjectNamespace("DATA")
        );
        const stub = yield* Schema.decodeUnknownEffect(ExpiringStub)(
          namespace.getByName("owner")
        );
        yield* Effect.promise(() => stub.expireCredential(watcherId));
        yield* _createFood("After expiry").pipe(
          Effect.provide(remoteServicesFor(writer))
        );
        expect(
          yield* Queue.take(socket.closed).pipe(Effect.timeout("5 seconds"))
        ).toBe(4001);
        expect(yield* Queue.size(socket.messages)).toBe(0);
      }).pipe(Effect.scoped, Effect.provide(_serverLayer()))
  );

  it.effect("caps the sockets of one credential, closing the oldest", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const sockets = yield* Effect.forEach(
        Array.from(
          { length: MaxSocketsPerCredential + 1 },
          (_, index) => index
        ),
        () =>
          _openSocket(session).pipe(
            Effect.tap((socket) => _nextRevision(socket))
          )
      );
      const [oldest, ...newest] = sockets;
      const first = yield* Effect.fromNullishOr(oldest);
      expect(
        yield* Queue.take(first.closed).pipe(Effect.timeout("5 seconds"))
      ).toBe(4002);
      yield* _createFood("Fan out").pipe(
        Effect.provide(remoteServicesFor(session))
      );
      const revisions = yield* Effect.forEach(newest, _nextRevision);
      expect(revisions).toEqual(newest.map(() => 1));
    }).pipe(Effect.scoped, Effect.provide(_serverLayer()))
  );

  it.effect("stops decompressing an import at the size limit", () =>
    Effect.gen(function* () {
      const session = yield* devLogin;
      const server = yield* TestServer;
      const bomb = yield* Effect.promise(() =>
        new Response(
          new Blob([new Uint8Array(40 * 1024 * 1024).fill(0x20)])
            .stream()
            .pipeThrough(new CompressionStream("gzip"))
        ).bytes()
      );
      expect(bomb.byteLength).toBeLessThan(1024 * 1024);
      const rejected = yield* server.request({
        path: "/sync/import",
        method: "POST",
        headers: {
          authorization: `Bearer ${session}`,
          "content-type": "application/octet-stream",
        },
        body: bomb,
      });
      expect(rejected.status).toBe(400);
      const body = yield* responseBody(ImportRejectedBody)(rejected);
      expect(body).toEqual({
        _tag: "ImportRejected",
        message: "The backup is larger than 32 MiB once decompressed.",
      });
      expect(yield* _currentRevision(session)).toBe(0);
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
