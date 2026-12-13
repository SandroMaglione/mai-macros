import {
  Context,
  Effect,
  Layer,
  Option,
  PubSub,
  Redacted,
  Stream,
  SubscriptionRef,
} from "effect";

export interface ServerCredentials {
  readonly serverUrl: string;
  readonly token: Redacted.Redacted<string>;
}

export class ServerConnection extends Context.Service<
  ServerConnection,
  {
    readonly current: Effect.Effect<Option.Option<ServerCredentials>>;
    readonly changes: Stream.Stream<Option.Option<ServerCredentials>>;
    readonly set: (credentials: ServerCredentials) => Effect.Effect<void>;
    readonly clear: Effect.Effect<void>;
    readonly expire: Effect.Effect<void>;
    readonly expirations: Stream.Stream<void>;
  }
>()("ServerConnection") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const current = yield* SubscriptionRef.make<
        Option.Option<ServerCredentials>
      >(Option.none());
      const expirations = yield* PubSub.unbounded<void>();
      return ServerConnection.of({
        current: SubscriptionRef.get(current),
        changes: SubscriptionRef.changes(current),
        set: (credentials) =>
          SubscriptionRef.set(current, Option.some(credentials)),
        clear: SubscriptionRef.set(current, Option.none()),
        expire: SubscriptionRef.getAndSet(current, Option.none()).pipe(
          Effect.flatMap((previous) =>
            Option.isSome(previous)
              ? PubSub.publish(expirations, undefined)
              : Effect.succeed(false)
          ),
          Effect.map(() => undefined)
        ),
        expirations: Stream.fromPubSub(expirations),
      });
    })
  );
}
