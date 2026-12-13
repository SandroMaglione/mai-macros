import { Option, Predicate } from "effect";
import { RpcClientError } from "effect/rpc/RpcClientError";

import { Forbidden, Unauthenticated, WriteFailed } from "../errors.ts";
import { RemoteFailure } from "../wire.ts";

export type RemoteFailureKind =
  | "Offline"
  | "Unauthorized"
  | "ServerError"
  | "InvalidResponse";

export interface RemoteFailureDescription {
  readonly kind: RemoteFailureKind;
  readonly title: string;
  readonly message: string;
}

const descriptions: Record<RemoteFailureKind, RemoteFailureDescription> = {
  Offline: {
    kind: "Offline",
    title: "No connection",
    message:
      "Mai cannot reach the server. Check your connection and try again.",
  },
  Unauthorized: {
    kind: "Unauthorized",
    title: "Signed out",
    message: "Your session is no longer valid. Sign in again to continue.",
  },
  ServerError: {
    kind: "ServerError",
    title: "Server problem",
    message:
      "The server could not complete the request. Try again in a moment.",
  },
  InvalidResponse: {
    kind: "InvalidResponse",
    title: "Unexpected answer",
    message:
      "The server answered in a way this version of the app cannot read. Update the app or try again.",
  },
};

const MaxCauseDepth = 8;

export const remoteFailureKindOf = (
  error: unknown
): Option.Option<RemoteFailureKind> => {
  if (error instanceof RpcClientError) {
    const reason = error.reason;
    if (reason._tag === "HttpError") {
      return Option.some(
        reason.kind === "TransportError" || reason.kind === "InvalidUrlError"
          ? "Offline"
          : reason.kind === "StatusCodeError"
            ? "ServerError"
            : "InvalidResponse"
      );
    }
    return Option.some(
      reason._tag === "RpcClientDefect" ? "InvalidResponse" : "Offline"
    );
  }
  if (error instanceof Unauthenticated || error instanceof Forbidden) {
    return Option.some("Unauthorized");
  }
  if (error instanceof WriteFailed || error instanceof RemoteFailure) {
    return Option.some("ServerError");
  }
  return Option.none();
};

export const describeRemoteFailure = (
  error: unknown
): Option.Option<RemoteFailureDescription> => {
  let current: unknown = error;
  for (let depth = 0; depth < MaxCauseDepth && current !== undefined; depth++) {
    const kind = remoteFailureKindOf(current);
    if (Option.isSome(kind)) {
      return Option.some(descriptions[kind.value]);
    }
    current = Predicate.hasProperty(current, "cause")
      ? current.cause
      : undefined;
  }
  return Option.none();
};

export const remoteFailureMessage = (options: {
  readonly error: unknown;
  readonly fallback: string;
}) =>
  Option.match(describeRemoteFailure(options.error), {
    onNone: () => options.fallback,
    onSome: (description) => `${description.title}. ${description.message}`,
  });

export const describeRemoteFailureKind = (kind: RemoteFailureKind) =>
  descriptions[kind];
