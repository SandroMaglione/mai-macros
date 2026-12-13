import { ReadOutcome } from "@mai/api/client/read-cache";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema, Stream } from "effect";

import { ConnectionStatus } from "./services/account.ts";
import { Connectivity } from "./services/connectivity.ts";

export const connectionHintMessage = "This may be out of date · Reconnecting…";

export const ConnectionSignal = Schema.TaggedUnion({
  Connection: { status: ConnectionStatus },
  Read: { outcome: ReadOutcome },
});

export type ConnectionSignal = typeof ConnectionSignal.Type;

const _isDown = (status: ConnectionStatus) =>
  status === "Offline" || status === "Connecting";

export const ConnectionHintStates = Machine.state({
  fields: { connection: ConnectionStatus },
  states: {
    Current: {},
    Checking: {},
    Outdated: {},
  },
});

export const ConnectionHintMachine = Machine.make({
  id: "ConnectionHint",
  root: ConnectionHintStates,
  events: Machine.events({}),
  timers: { connectionGrace: "3 seconds" },
  streams: {
    signals: Stream.unwrap(
      Effect.gen(function* () {
        const connectivity = yield* Connectivity;

        return Stream.merge(
          connectivity.connection.pipe(
            Stream.map((status) =>
              ConnectionSignal.cases.Connection.make({ status })
            )
          ),
          connectivity.reads.pipe(
            Stream.map((outcome) =>
              ConnectionSignal.cases.Read.make({ outcome })
            )
          )
        );
      })
    ),
  },
}).handle({
  root: { connection: "Connecting" },
  initial: { target: "Current" },
  states: {
    Current: {
      invoke: {
        src: "signals",
        onElement: {
          branches: [
            { target: "Checking", update: "root" },
            { target: "Outdated" },
            { update: "root" },
            { stay: true },
          ],
          resolve: ({ element, select }) =>
            element._tag === "Connection"
              ? _isDown(element.status)
                ? select.target("Checking", {
                    update: { root: { connection: element.status } },
                  })
                : select.update({ root: { connection: element.status } })
              : element.outcome === "Unanswered"
                ? select.target("Outdated")
                : select.stay(),
        },
        onDone: { stay: true },
      },
    },
    Checking: {
      invoke: [
        {
          src: "signals",
          onElement: {
            branches: [
              { target: "Current", update: "root" },
              { target: "Outdated" },
              { update: "root" },
              { stay: true },
            ],
            resolve: ({ element, select }) =>
              element._tag === "Connection"
                ? _isDown(element.status)
                  ? select.update({ root: { connection: element.status } })
                  : select.target("Current", {
                      update: { root: { connection: element.status } },
                    })
                : element.outcome === "Unanswered"
                  ? select.target("Outdated")
                  : select.stay(),
          },
          onDone: { stay: true },
        },
        { src: "connectionGrace", onDone: { target: "Outdated" } },
      ],
    },
    Outdated: {
      invoke: {
        src: "signals",
        onElement: {
          branches: [{ target: "Current" }, { update: "root" }, { stay: true }],
          resolve: ({ element, root, select }) =>
            element._tag === "Connection"
              ? select.update({ root: { connection: element.status } })
              : element.outcome === "Answered" && root.connection === "Live"
                ? select.target("Current")
                : select.stay(),
        },
        onDone: { stay: true },
      },
    },
  },
});
