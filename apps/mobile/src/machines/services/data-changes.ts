import { Context, Effect, Stream } from "effect";

import type { ConnectionStatus } from "./account.ts";

export class DataChanges extends Context.Service<
  DataChanges,
  { readonly changes: Stream.Stream<void> }
>()("DataChanges") {}

export const reconnections = <E, R>(
  status: Stream.Stream<ConnectionStatus, E, R>
) =>
  status.pipe(
    Stream.changes,
    Stream.drop(1),
    Stream.filter((current) => current === "Live"),
    Stream.map(() => undefined)
  );

export const reloadOnDataChange = <A, E, R>(load: Effect.Effect<A, E, R>) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const data = yield* DataChanges;
      return data.changes.pipe(
        Stream.switchMap(() =>
          Stream.fromEffect(load).pipe(
            Stream.catchCause((cause) =>
              Stream.fromEffect(
                Effect.logWarning(
                  "Could not reload the screen after a data change",
                  cause
                )
              ).pipe(Stream.drain)
            )
          )
        )
      );
    })
  );
