import { describe, expect, it } from "@effect/vitest";
import { Option } from "effect";
import { HttpClientErrorSchema } from "effect/http/HttpClientError";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";

import {
  describeRemoteFailure,
  remoteFailureMessage,
} from "../src/client/failure.ts";
import { Unauthenticated } from "../src/errors.ts";

class StoreFailure extends Error {
  constructor(readonly cause: unknown) {
    super("The store failed.");
  }
}

const _httpFailure = (
  kind: "TransportError" | "InvalidUrlError" | "StatusCodeError" | "DecodeError"
) => new RpcClientError({ reason: new HttpClientErrorSchema({ kind }) });

const _kind = (error: unknown) =>
  Option.map(describeRemoteFailure(error), (description) => description.kind);

describe("describeRemoteFailure", () => {
  it("names a failed request without an answer as no connection", () => {
    expect(_kind(_httpFailure("TransportError"))).toEqual(
      Option.some("Offline")
    );
    expect(_kind(_httpFailure("InvalidUrlError"))).toEqual(
      Option.some("Offline")
    );
  });

  it("names an error status as a server problem", () => {
    expect(_kind(_httpFailure("StatusCodeError"))).toEqual(
      Option.some("ServerError")
    );
  });

  it("names an unreadable answer as an unexpected answer", () => {
    expect(_kind(_httpFailure("DecodeError"))).toEqual(
      Option.some("InvalidResponse")
    );
    expect(
      _kind(
        new RpcClientError({
          reason: new RpcClientDefect({ message: "bad", cause: "bad" }),
        })
      )
    ).toEqual(Option.some("InvalidResponse"));
  });

  it("names a rejected credential as signed out", () => {
    expect(_kind(new Unauthenticated({ message: "expired" }))).toEqual(
      Option.some("Unauthorized")
    );
  });

  it("finds the transport failure under a domain store error", () => {
    expect(
      remoteFailureMessage({
        error: new StoreFailure(_httpFailure("TransportError")),
        fallback: "Could not load.",
      })
    ).toBe(
      "No connection. Mai cannot reach the server. Check your connection and try again."
    );
  });

  it("keeps the screen's own message for a local failure", () => {
    expect(
      remoteFailureMessage({
        error: new StoreFailure("disk full"),
        fallback: "Could not load.",
      })
    ).toBe("Could not load.");
  });
});
