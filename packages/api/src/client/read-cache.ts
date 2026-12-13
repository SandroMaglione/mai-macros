import {
  Context,
  Effect,
  Layer,
  MutableHashMap,
  Option,
  PubSub,
  Ref,
  Schema,
  Stream,
} from "effect";
import { RpcClient } from "effect/rpc";
import type { RpcMessage } from "effect/rpc";

import type { Revision } from "../http/api.ts";
import { MaiRpcs } from "../rpc/index.ts";
import { RequiredScope } from "../scopes.ts";

type EncodedExit = RpcMessage.ExitEncoded<unknown, unknown>;

interface CacheStamp {
  readonly revision: Option.Option<Revision>;
  readonly writeEpoch: number;
}

interface CachedRead {
  readonly key: string;
  readonly exit: EncodedExit;
  readonly stamp: CacheStamp;
}

export const ReadOutcome = Schema.Literals(["Answered", "Unanswered"]);

export type ReadOutcome = typeof ReadOutcome.Type;

export type CacheLookup =
  | { readonly _tag: "Miss" }
  | { readonly _tag: "Fresh"; readonly exit: EncodedExit }
  | { readonly _tag: "Stale"; readonly exit: EncodedExit };

const emptyState: {
  readonly knownRevision: Option.Option<Revision>;
  readonly lastRevision: Option.Option<Revision>;
  readonly writeEpoch: number;
  readonly entries: readonly CachedRead[];
} = {
  knownRevision: Option.none(),
  lastRevision: Option.none(),
  writeEpoch: 0,
  entries: [],
};

const DefaultMaxEntries = 48;

export const readRpcTags: readonly string[] = [...MaiRpcs.requests.values()]
  .filter((rpc) => Context.get(rpc.annotations, RequiredScope) === "read")
  .map((rpc) => rpc._tag);

export class ReadCache extends Context.Service<
  ReadCache,
  {
    readonly lookup: (key: string) => Effect.Effect<CacheLookup>;
    readonly stamp: Effect.Effect<CacheStamp>;
    readonly store: (entry: CachedRead) => Effect.Effect<void>;
    readonly noteWrite: Effect.Effect<void>;
    readonly noteRefreshed: Effect.Effect<void>;
    readonly observeRevision: (revision: Revision) => Effect.Effect<void>;
    readonly forgetRevision: Effect.Effect<void>;
    readonly clear: Effect.Effect<void>;
    readonly changes: Stream.Stream<void>;
    readonly noteRead: (outcome: ReadOutcome) => Effect.Effect<void>;
    readonly reads: Stream.Stream<ReadOutcome>;
    readonly size: Effect.Effect<number>;
  }
>()("@mai/api/ReadCache") {
  static readonly make = Effect.fnUntraced(function* (options: {
    readonly maxEntries: number;
  }) {
    const state = yield* Ref.make(emptyState);
    const changes = yield* PubSub.unbounded<void>();
    const reads = yield* PubSub.sliding<ReadOutcome>(16);
    return ReadCache.of({
      lookup: (key) =>
        Ref.get(state).pipe(
          Effect.map((current): CacheLookup => {
            const entry = current.entries.find(
              (candidate) => candidate.key === key
            );
            if (
              entry === undefined ||
              entry.stamp.writeEpoch < current.writeEpoch
            ) {
              return { _tag: "Miss" };
            }
            const fresh =
              Option.isSome(current.knownRevision) &&
              Option.isSome(entry.stamp.revision) &&
              entry.stamp.revision.value === current.knownRevision.value;
            return fresh
              ? { _tag: "Fresh", exit: entry.exit }
              : { _tag: "Stale", exit: entry.exit };
          })
        ),
      stamp: Ref.get(state).pipe(
        Effect.map((current) => ({
          revision: current.knownRevision,
          writeEpoch: current.writeEpoch,
        }))
      ),
      store: (entry) =>
        Ref.update(state, (current) => ({
          ...current,
          entries: [
            entry,
            ...current.entries.filter(
              (candidate) => candidate.key !== entry.key
            ),
          ].slice(0, options.maxEntries),
        })),
      noteWrite: Ref.update(state, (current) => ({
        ...current,
        knownRevision: Option.none(),
        writeEpoch: current.writeEpoch + 1,
      })),
      noteRefreshed: PubSub.publish(changes, undefined).pipe(
        Effect.map(() => undefined)
      ),
      observeRevision: (revision) =>
        Ref.modify(state, (current) => {
          const advanced =
            Option.isSome(current.lastRevision) &&
            revision > current.lastRevision.value;
          return [
            advanced,
            {
              ...current,
              knownRevision: Option.some(revision),
              lastRevision: Option.some(
                Option.isSome(current.lastRevision) &&
                  current.lastRevision.value > revision
                  ? current.lastRevision.value
                  : revision
              ),
            },
          ] as const;
        }).pipe(
          Effect.flatMap((advanced) =>
            advanced
              ? PubSub.publish(changes, undefined)
              : Effect.succeed(false)
          ),
          Effect.map(() => undefined)
        ),
      forgetRevision: Ref.update(state, (current) => ({
        ...current,
        knownRevision: Option.none(),
      })),
      clear: Ref.set(state, emptyState),
      changes: Stream.fromPubSub(changes),
      noteRead: (outcome) =>
        PubSub.publish(reads, outcome).pipe(Effect.map(() => undefined)),
      reads: Stream.fromPubSub(reads),
      size: Ref.get(state).pipe(
        Effect.map((current) => current.entries.length)
      ),
    });
  });

  static readonly layer = Layer.effect(
    this,
    this.make({ maxEntries: DefaultMaxEntries })
  );
}

export class CachedProtocolEvents extends Context.Service<
  CachedProtocolEvents,
  { readonly unauthenticated: Effect.Effect<void> }
>()("@mai/api/CachedProtocolEvents") {}

const UnauthenticatedExit = Schema.Struct({
  _tag: Schema.Literal("Failure"),
  cause: Schema.Array(
    Schema.Struct({
      _tag: Schema.Literal("Fail"),
      error: Schema.Struct({ _tag: Schema.Literal("Unauthenticated") }),
    })
  ).check(Schema.isMinLength(1)),
});

const isServerFault = Schema.is(
  Schema.Union([
    Schema.Struct({ _tag: Schema.Literal("Die") }),
    Schema.Struct({
      _tag: Schema.Literal("Fail"),
      error: Schema.Struct({ _tag: Schema.Literal("RemoteFailure") }),
    }),
  ])
);

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const makeCachedProtocol = Effect.fnUntraced(function* (options: {
  readonly inner: RpcClient.Protocol["Service"];
  readonly readTags: readonly string[];
}) {
  const cache = yield* ReadCache;
  const events = yield* CachedProtocolEvents;
  const scope = yield* Effect.scope;
  const writers = MutableHashMap.empty<
    number,
    (data: RpcMessage.FromServerEncoded) => Effect.Effect<void>
  >();
  const pending = MutableHashMap.empty<
    string,
    | {
        readonly _tag: "Read";
        readonly key: string;
        readonly stamp: CacheStamp;
      }
    | {
        readonly _tag: "Refresh";
        readonly key: string;
        readonly stamp: CacheStamp;
        readonly previous: EncodedExit;
      }
    | { readonly _tag: "Write" }
  >();

  const onExit = Effect.fnUntraced(function* (input: {
    readonly data: RpcMessage.ResponseExitEncoded;
    readonly forward: Effect.Effect<void>;
  }) {
    const id = String(input.data.requestId);
    const entry = MutableHashMap.get(pending, id);
    MutableHashMap.remove(pending, id);
    if (
      Option.isSome(
        Schema.decodeUnknownOption(UnauthenticatedExit)(input.data.exit)
      )
    ) {
      yield* cache.clear;
      yield* events.unauthenticated;
    }
    const succeeded = input.data.exit._tag === "Success";
    if (Option.isNone(entry)) {
      return yield* input.forward;
    }
    const value = entry.value;
    if (value._tag === "Write") {
      if (succeeded) {
        yield* cache.noteWrite;
      }
      return yield* input.forward;
    }
    yield* cache.noteRead(
      input.data.exit._tag === "Failure" &&
        input.data.exit.cause.some(isServerFault)
        ? "Unanswered"
        : "Answered"
    );
    if (succeeded) {
      yield* cache.store({
        key: value.key,
        exit: input.data.exit,
        stamp: value.stamp,
      });
    }
    if (value._tag === "Read") {
      return yield* input.forward;
    }
    const unchanged =
      (yield* encodeJson(value.previous)) ===
      (yield* encodeJson(input.data.exit));
    if (succeeded && !unchanged) {
      yield* cache.noteRefreshed;
    }
  });

  const respond = (input: {
    readonly clientId: number;
    readonly data: RpcMessage.FromServerEncoded;
  }) =>
    Option.match(MutableHashMap.get(writers, input.clientId), {
      onNone: () => Effect.void,
      onSome: (write) => write(input.data),
    });

  const sendRead = Effect.fnUntraced(function* (input: {
    readonly clientId: number;
    readonly request: RpcMessage.RequestEncoded;
  }) {
    const key = `${input.request.tag}:${yield* encodeJson(input.request.payload).pipe(Effect.orDie)}`;
    const id = String(input.request.id);
    const unanswered = Effect.suspend(() => {
      if (!MutableHashMap.has(pending, id)) {
        return Effect.void;
      }
      MutableHashMap.remove(pending, id);
      return cache.noteRead("Unanswered");
    });
    const lookup = yield* cache.lookup(key);
    const stamp = yield* cache.stamp;
    if (lookup._tag === "Miss") {
      MutableHashMap.set(pending, id, { _tag: "Read", key, stamp });
      return yield* options.inner
        .send(input.clientId, input.request)
        .pipe(Effect.tapError(() => unanswered));
    }
    yield* respond({
      clientId: input.clientId,
      data: { _tag: "Exit", requestId: input.request.id, exit: lookup.exit },
    });
    if (lookup._tag === "Fresh") {
      return yield* cache.noteRead("Answered");
    }
    MutableHashMap.set(pending, id, {
      _tag: "Refresh",
      key,
      stamp,
      previous: lookup.exit,
    });
    yield* options.inner.send(input.clientId, input.request).pipe(
      Effect.catch((error) =>
        unanswered.pipe(
          Effect.andThen(
            Effect.logDebug("A background refresh did not complete", error)
          )
        )
      ),
      Effect.forkIn(scope)
    );
  });

  return RpcClient.Protocol.of({
    ...options.inner,
    run: (clientId, write) => {
      MutableHashMap.set(writers, clientId, write);
      return options.inner
        .run(clientId, (data) =>
          data._tag === "Exit"
            ? onExit({ data, forward: write(data) }).pipe(Effect.orDie)
            : write(data)
        )
        .pipe(
          Effect.ensuring(
            Effect.sync(() => MutableHashMap.remove(writers, clientId))
          )
        );
    },
    send: (clientId, request, transferables) => {
      if (request._tag !== "Request") {
        return options.inner.send(clientId, request, transferables);
      }
      if (options.readTags.includes(request.tag)) {
        return sendRead({ clientId, request });
      }
      MutableHashMap.set(pending, String(request.id), { _tag: "Write" });
      return options.inner.send(clientId, request, transferables);
    },
  });
});

export const cachedProtocolLayer = <E, R>(
  inner: Layer.Layer<RpcClient.Protocol, E, R>
) =>
  Layer.effect(
    RpcClient.Protocol,
    Effect.flatMap(RpcClient.Protocol, (protocol) =>
      makeCachedProtocol({ inner: protocol, readTags: readRpcTags })
    )
  ).pipe(Layer.provide(inner));
