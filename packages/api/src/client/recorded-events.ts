import {
  RecordedEvents,
  RecordedEventsInputSchemas,
} from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStoreError } from "@mai/event-tracking/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure(
  (cause) => new EventTrackingStoreError({ cause })
);

export const RemoteRecordedEventsLayer = Layer.effect(
  RecordedEvents,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return RecordedEvents.of({
      recordNow: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.recordNow,
            input,
            send: () => client["RecordedEvents.recordNow"](input),
          })
        ),
      recordOnPastDay: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.recordOnPastDay,
            input,
            send: () => client["RecordedEvents.recordOnPastDay"](input),
          })
        ),
      recordOnDay: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.recordOnDay,
            input,
            send: () => client["RecordedEvents.recordOnDay"](input),
          })
        ),
      recordManyOnPastDay: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.recordManyOnPastDay,
            input,
            send: () => client["RecordedEvents.recordManyOnPastDay"](input),
          })
        ),
      listRecent: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.listRecent,
            input,
            send: () => client["RecordedEvents.listRecent"](input),
          })
        ),
      listRange: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.listRange,
            input,
            send: () => client["RecordedEvents.listRange"](input),
          })
        ),
      update: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.update,
            input,
            send: () => client["RecordedEvents.update"](input),
          })
        ),
      setTime: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.setTime,
            input,
            send: () => client["RecordedEvents.setTime"](input),
          })
        ),
      delete: ({ input }) =>
        remote(
          sendValid({
            schema: RecordedEventsInputSchemas.delete,
            input,
            send: () => client["RecordedEvents.delete"](input),
          })
        ),
    });
  })
);
