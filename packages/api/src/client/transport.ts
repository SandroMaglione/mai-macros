import { Effect } from "effect";
import { RpcClientError } from "effect/rpc/RpcClientError";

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
      )
    );
