import { Effect, Schema } from "effect";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";

import { Forbidden, Unauthenticated, WriteFailed } from "../errors.ts";

export type TransportFailure =
  | RpcClientError
  | Unauthenticated
  | Forbidden
  | WriteFailed;

export const asStoreFailure =
  <StoreError>(toStoreError: (cause: TransportFailure) => StoreError) =>
  <A, E, R>(effect: Effect.Effect<A, E | TransportFailure, R>) =>
    effect.pipe(
      Effect.catchIf(
        (error): error is TransportFailure =>
          error instanceof RpcClientError ||
          error instanceof Unauthenticated ||
          error instanceof Forbidden ||
          error instanceof WriteFailed,
        (cause) => Effect.fail(toStoreError(cause))
      ),
      Effect.catchDefect((defect) =>
        Effect.fail(
          toStoreError(
            new RpcClientError({
              reason: new RpcClientDefect({
                message: "The server answer could not be read.",
                cause: defect,
              }),
            })
          )
        )
      )
    );

export const sendValid = <S extends Schema.Top, A, E, R>(options: {
  readonly schema: S;
  readonly input: S["Encoded"];
  readonly send: () => Effect.Effect<A, E, R>;
}) =>
  Schema.decodeEffect(options.schema)(options.input).pipe(
    Effect.andThen(options.send)
  );
