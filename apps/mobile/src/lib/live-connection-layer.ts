import { ReadCache } from "@mai/api/client/read-cache";
import {
  Context,
  Duration,
  Effect,
  Layer,
  Queue,
  Stream,
  SubscriptionRef,
} from "effect";
import { AppState } from "react-native";

import type { ConnectionStatus } from "@/machines/services/account";
import { DataChanges } from "@/machines/services/data-changes";

import { runRevisionFeed } from "./revision-feed.ts";
import { ServerConnection } from "./server-connection.ts";
import { WebSocketRevisionTransport } from "./websocket-transport.ts";

const DataChangeDebounce = Duration.millis(250);

const _isForeground = (state: string | null | undefined) =>
  state !== "background";

const foregroundChanges = Stream.concat(
  Stream.sync(() => _isForeground(AppState.currentState)),
  Stream.callback<boolean>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() =>
        AppState.addEventListener("change", (state) => {
          Queue.offerUnsafe(queue, _isForeground(state));
        })
      ),
      (subscription) =>
        Effect.sync(() => {
          subscription.remove();
        })
    )
  )
).pipe(Stream.changes);

export class LiveConnection extends Context.Service<
  LiveConnection,
  { readonly status: Stream.Stream<ConnectionStatus> }
>()("LiveConnection") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const connection = yield* ServerConnection;
      const cache = yield* ReadCache;
      const status = yield* SubscriptionRef.make<ConnectionStatus>("Offline");
      yield* runRevisionFeed({
        transport: WebSocketRevisionTransport,
        credentials: connection.changes,
        foreground: foregroundChanges,
        onRevision: cache.observeRevision,
        onStatus: (next) =>
          SubscriptionRef.set(status, next).pipe(
            Effect.andThen(next === "Live" ? Effect.void : cache.forgetRevision)
          ),
        onUnauthorized: connection.expire,
        initialDelay: Duration.seconds(1),
        maxDelay: Duration.seconds(30),
      }).pipe(Effect.forkScoped);
      return LiveConnection.of({ status: SubscriptionRef.changes(status) });
    })
  );
}

export const DataChangesLayer = Layer.effect(
  DataChanges,
  Effect.gen(function* () {
    const cache = yield* ReadCache;
    return DataChanges.of({
      changes: cache.changes.pipe(Stream.debounce(DataChangeDebounce)),
    });
  })
);
