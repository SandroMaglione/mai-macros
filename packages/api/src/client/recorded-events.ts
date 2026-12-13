import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStoreError } from "@mai/event-tracking/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure(
  (cause) => new EventTrackingStoreError({ cause })
);

export const RemoteRecordedEventsLayer = Layer.effect(
  RecordedEvents,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return RecordedEvents.of({
      recordNow: ({ input }) =>
        remote(client["RecordedEvents.recordNow"](input)),
      recordOnPastDay: ({ input }) =>
        remote(client["RecordedEvents.recordOnPastDay"](input)),
      recordManyOnPastDay: ({ input }) =>
        remote(client["RecordedEvents.recordManyOnPastDay"](input)),
      listRecent: ({ input }) =>
        remote(client["RecordedEvents.listRecent"](input)),
      listRange: ({ input }) =>
        remote(client["RecordedEvents.listRange"](input)),
      delete: ({ input }) => remote(client["RecordedEvents.delete"](input)),
    });
  })
);
