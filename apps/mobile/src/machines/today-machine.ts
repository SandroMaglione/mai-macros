import * as Domain from "@mai/nutrition/domain";
import { Machine } from "@typeonce/effect-machine";
import { Clock, Effect, Option, Schema, Stream } from "effect";

import { dateKeyFromDate } from "../lib/date-keys.ts";
import { AppActivity } from "./services/app-activity.ts";

export const TodayStates = Machine.state({
  fields: { dateKey: Domain.DateKey },
  states: { Tracking: {} },
});

export const TodayMachine = Machine.make({
  id: "Today",
  root: TodayStates,
  events: Machine.events({}),
  input: Schema.Struct({ dateKey: Domain.DateKey }),
  streams: {
    trackToday: Stream.unwrap(
      Effect.gen(function* () {
        const appActivity = yield* AppActivity;

        return Stream.merge(
          Stream.tick("1 minute"),
          appActivity.activations
        ).pipe(
          Stream.mapEffect(() => Clock.currentTimeMillis),
          Stream.map((millis) =>
            Schema.decodeOption(Domain.DateKey)(
              dateKeyFromDate({ date: new Date(millis) })
            )
          ),
          Stream.filter(Option.isSome),
          Stream.map(({ value }) => value)
        );
      })
    ),
  },
}).handle({
  root: ({ input }) => ({ dateKey: input.dateKey }),
  initial: { target: "Tracking" },
  states: {
    Tracking: {
      invoke: {
        src: "trackToday",
        onElement: {
          update: { root: ({ element }) => ({ dateKey: element }) },
        },
        onDone: { stay: true },
      },
    },
  },
});
