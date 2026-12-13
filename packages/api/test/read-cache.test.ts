import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber, Layer, Ref, Stream } from "effect";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcMessage } from "effect/rpc";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";

import {
  CachedProtocolEvents,
  ReadCache,
  makeCachedProtocol,
  readRpcTags,
} from "../src/client/read-cache.ts";
import { Revision } from "../src/http/api.ts";

const _request = ({ id, tag }: { readonly id: string; readonly tag: string }) =>
  ({
    _tag: "Request",
    id,
    tag,
    payload: { dateKey: "2026-12-13" },
    headers: [],
  }) satisfies RpcMessage.RequestEncoded;

const setup = Effect.gen(function* () {
  const server: {
    readonly sent: Ref.Ref<readonly string[]>;
    readonly answer: Ref.Ref<RpcMessage.ExitEncoded<unknown, unknown>>;
    readonly reachable: Ref.Ref<boolean>;
  } = {
    reachable: yield* Ref.make(true),
    sent: yield* Ref.make<readonly string[]>([]),
    answer: yield* Ref.make<RpcMessage.ExitEncoded<unknown, unknown>>({
      _tag: "Success",
      value: ["first"],
    }),
  };
  const received = yield* Ref.make<readonly RpcMessage.FromServerEncoded[]>([]);
  const expirations = yield* Ref.make(0);
  const inner = yield* RpcClient.Protocol.make((write) =>
    Effect.gen(function* () {
      const serialization = yield* RpcSerialization.RpcSerialization;
      return {
        send: (clientId, request) =>
          request._tag === "Request"
            ? Ref.get(server.reachable).pipe(
                Effect.flatMap((reachable) =>
                  reachable
                    ? Effect.void
                    : Effect.fail(
                        new RpcClientError({
                          reason: new RpcClientDefect({
                            message: "The server is unreachable",
                            cause: null,
                          }),
                        })
                      )
                ),
                Effect.andThen(
                  Ref.update(server.sent, (all) => [...all, request.tag])
                ),
                Effect.andThen(Ref.get(server.answer)),
                Effect.flatMap((exit) =>
                  write(clientId, {
                    _tag: "Exit",
                    requestId: request.id,
                    exit,
                  })
                )
              )
            : Effect.void,
        supportsAck: false,
        supportsTransferables: false,
        codecFor: serialization.codecFor,
      };
    })
  );
  const cache = yield* ReadCache;
  const protocol = yield* makeCachedProtocol({
    inner,
    readTags: readRpcTags,
  }).pipe(
    Effect.provideService(CachedProtocolEvents, {
      unauthenticated: Ref.update(expirations, (count) => count + 1),
    })
  );
  yield* protocol
    .run(0, (data) => Ref.update(received, (all) => [...all, data]))
    .pipe(Effect.forkScoped);
  yield* Effect.yieldNow;
  return { cache, expirations, protocol, received, server };
});

const TestLayer = Layer.mergeAll(
  Layer.effect(ReadCache, ReadCache.make({ maxEntries: 4 })),
  RpcSerialization.layerJson
);

describe("read cache protocol", () => {
  it.effect("serves a read at the same revision from memory", () =>
    Effect.gen(function* () {
      const { cache, protocol, received, server } = yield* setup;
      yield* cache.observeRevision(Revision.make(3));
      yield* protocol.send(0, _request({ id: "1", tag: "NutritionViews.day" }));
      yield* protocol.send(0, _request({ id: "2", tag: "NutritionViews.day" }));
      expect(yield* Ref.get(server.sent)).toEqual(["NutritionViews.day"]);
      expect((yield* Ref.get(received)).length).toBe(2);
    }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );

  it.effect(
    "answers a stale read at once and refreshes it in the background",
    () =>
      Effect.gen(function* () {
        const { cache, protocol, received, server } = yield* setup;
        const changes = yield* cache.changes.pipe(
          Stream.take(1),
          Stream.runCollect,
          Effect.forkScoped
        );
        yield* Effect.yieldNow;
        yield* cache.observeRevision(Revision.make(1));
        yield* protocol.send(0, _request({ id: "1", tag: "Foods.list" }));
        yield* cache.observeRevision(Revision.make(2));
        yield* Ref.set(server.answer, { _tag: "Success", value: ["second"] });
        yield* protocol.send(0, _request({ id: "2", tag: "Foods.list" }));
        yield* Effect.yieldNow;
        const responses = yield* Ref.get(received);
        expect(responses).toEqual([
          {
            _tag: "Exit",
            requestId: "1",
            exit: { _tag: "Success", value: ["first"] },
          },
          {
            _tag: "Exit",
            requestId: "2",
            exit: { _tag: "Success", value: ["first"] },
          },
        ]);
        expect(yield* Ref.get(server.sent)).toEqual([
          "Foods.list",
          "Foods.list",
        ]);
        expect((yield* Fiber.join(changes)).length).toBe(1);
        yield* protocol.send(0, _request({ id: "3", tag: "Foods.list" }));
        expect((yield* Ref.get(received)).at(-1)).toEqual({
          _tag: "Exit",
          requestId: "3",
          exit: { _tag: "Success", value: ["second"] },
        });
      }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );

  it.effect("a successful write makes every cached read miss", () =>
    Effect.gen(function* () {
      const { cache, protocol, server } = yield* setup;
      yield* cache.observeRevision(Revision.make(1));
      yield* protocol.send(0, _request({ id: "1", tag: "Foods.list" }));
      yield* protocol.send(0, _request({ id: "2", tag: "MealEntries.create" }));
      yield* protocol.send(0, _request({ id: "3", tag: "Foods.list" }));
      expect(yield* Ref.get(server.sent)).toEqual([
        "Foods.list",
        "MealEntries.create",
        "Foods.list",
      ]);
    }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );

  it.effect("an unauthenticated answer clears the cache and reports it", () =>
    Effect.gen(function* () {
      const { cache, expirations, protocol, server } = yield* setup;
      yield* cache.observeRevision(Revision.make(1));
      yield* protocol.send(0, _request({ id: "1", tag: "Foods.list" }));
      expect(yield* cache.size).toBe(1);
      yield* Ref.set(server.answer, {
        _tag: "Failure",
        cause: [
          {
            _tag: "Fail",
            error: { _tag: "Unauthenticated", message: "expired" },
          },
        ],
      });
      yield* protocol.send(0, _request({ id: "2", tag: "MealEntries.create" }));
      expect(yield* Ref.get(expirations)).toBe(1);
      expect(yield* cache.size).toBe(0);
    }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );

  it.effect("keeps only the most recent reads", () =>
    Effect.gen(function* () {
      const { cache, protocol } = yield* setup;
      yield* Effect.forEach(
        ["1", "2", "3", "4", "5", "6"],
        (id) =>
          protocol
            .send(
              0,
              _request({
                id,
                tag: "Foods.list",
              }) satisfies RpcMessage.RequestEncoded
            )
            .pipe(
              Effect.andThen(
                protocol.send(0, {
                  ..._request({ id: `${id}b`, tag: "Foods.get" }),
                  payload: { foodId: id },
                })
              )
            ),
        { discard: true }
      );
      expect(yield* cache.size).toBe(4);
    }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );

  it.effect(
    "reports whether each read reached the server or the live revision",
    () =>
      Effect.gen(function* () {
        const { cache, protocol, server } = yield* setup;
        const outcomes = yield* cache.reads.pipe(
          Stream.take(6),
          Stream.runCollect,
          Effect.forkScoped
        );
        yield* Effect.yieldNow;
        yield* cache.observeRevision(Revision.make(1));
        yield* protocol.send(0, _request({ id: "1", tag: "Foods.list" }));
        yield* protocol.send(0, _request({ id: "2", tag: "Foods.list" }));
        yield* cache.forgetRevision;
        yield* Ref.set(server.reachable, false);
        yield* protocol.send(0, _request({ id: "3", tag: "Foods.list" }));
        yield* Effect.yieldNow;
        const missed = yield* protocol
          .send(0, _request({ id: "4", tag: "NutritionViews.day" }))
          .pipe(Effect.flip);
        yield* Ref.set(server.reachable, true);
        yield* Ref.set(server.answer, {
          _tag: "Failure",
          cause: [
            {
              _tag: "Fail",
              error: { _tag: "RemoteFailure", message: "The store failed" },
            },
          ],
        });
        yield* protocol.send(0, _request({ id: "5", tag: "Foods.get" }));
        yield* Ref.set(server.answer, {
          _tag: "Failure",
          cause: [{ _tag: "Fail", error: { _tag: "NoNutritionReportPlans" } }],
        });
        yield* protocol.send(0, _request({ id: "6", tag: "Foods.get" }));
        yield* Effect.yieldNow;

        expect(missed).toBeInstanceOf(RpcClientError);
        expect(yield* Fiber.join(outcomes)).toEqual([
          "Answered",
          "Answered",
          "Unanswered",
          "Unanswered",
          "Unanswered",
          "Answered",
        ]);
      }).pipe(Effect.scoped, Effect.provide(TestLayer))
  );
});
