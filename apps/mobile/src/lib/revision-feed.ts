import type { Revision } from "@mai/api/http/api";
import {
  Duration,
  Effect,
  Exit,
  Option,
  Random,
  Ref,
  Schema,
  Stream,
} from "effect";

import type { ConnectionStatus } from "@/machines/services/account";

import type { ServerCredentials } from "./server-connection.ts";

export const RevisionSocketFailureReason = Schema.Literals([
  "Unauthorized",
  "Unreachable",
]);

export class RevisionSocketFailure extends Schema.TaggedError<RevisionSocketFailure>()(
  "RevisionSocketFailure",
  { reason: RevisionSocketFailureReason, message: Schema.String }
) {}

export interface RevisionTransport {
  readonly connect: (
    credentials: ServerCredentials
  ) => Stream.Stream<Revision, RevisionSocketFailure>;
}

export interface RevisionFeedOptions {
  readonly transport: RevisionTransport;
  readonly credentials: Stream.Stream<Option.Option<ServerCredentials>>;
  readonly foreground: Stream.Stream<boolean>;
  readonly onRevision: (revision: Revision) => Effect.Effect<void>;
  readonly onStatus: (status: ConnectionStatus) => Effect.Effect<void>;
  readonly onUnauthorized: Effect.Effect<void>;
  readonly initialDelay: Duration.Duration;
  readonly maxDelay: Duration.Duration;
}

export const ReconnectSchedule = {
  initialDelay: Duration.millis(500),
  maxDelay: Duration.seconds(5),
} as const;

export const reconnectDelay = (options: {
  readonly attempt: number;
  readonly initialDelay: Duration.Duration;
  readonly maxDelay: Duration.Duration;
  readonly jitter: number;
}) =>
  Duration.times(
    Duration.min(
      Duration.times(
        options.initialDelay,
        2 ** Math.max(0, options.attempt - 1)
      ),
      options.maxDelay
    ),
    1 - Math.min(Math.max(options.jitter, 0), 1) / 2
  );

export const connectUntilUnauthorized = (input: {
  readonly options: RevisionFeedOptions;
  readonly credentials: ServerCredentials;
}) =>
  Effect.gen(function* () {
    const { options } = input;
    const attempt = yield* Ref.make(0);
    while (true) {
      yield* options.onStatus("Connecting");
      const received = yield* Ref.make(false);
      const exit = yield* options.transport.connect(input.credentials).pipe(
        Stream.runForEach((revision) =>
          Ref.getAndSet(received, true).pipe(
            Effect.flatMap((already) =>
              already ? Effect.void : options.onStatus("Live")
            ),
            Effect.andThen(options.onRevision(revision))
          )
        ),
        Effect.exit
      );
      const unauthorized =
        Exit.isFailure(exit) &&
        Option.exists(
          Exit.findErrorOption(exit),
          (error) => error.reason === "Unauthorized"
        );
      if (unauthorized) {
        yield* options.onStatus("Offline");
        return yield* options.onUnauthorized;
      }
      const connected = yield* Ref.get(received);
      const next = yield* Ref.updateAndGet(attempt, (count) =>
        connected ? 1 : count + 1
      );
      yield* options.onStatus("Offline");
      yield* Effect.sleep(
        reconnectDelay({
          attempt: next,
          initialDelay: options.initialDelay,
          maxDelay: options.maxDelay,
          jitter: yield* Random.next,
        })
      );
    }
  });

export const runRevisionFeed = (options: RevisionFeedOptions) =>
  Stream.zipLatest(options.credentials, options.foreground).pipe(
    Stream.switchMap(([credentials, foreground]) =>
      Stream.fromEffect(
        Option.isNone(credentials)
          ? options.onStatus("Offline")
          : foreground
            ? connectUntilUnauthorized({
                options,
                credentials: credentials.value,
              })
            : options.onStatus("Paused")
      )
    ),
    Stream.runDrain
  );
