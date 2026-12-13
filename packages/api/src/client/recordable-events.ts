import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { EventTrackingStoreError } from "@mai/event-tracking/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure } from "./transport.ts";

const remote = asStoreFailure(
  (cause) => new EventTrackingStoreError({ cause })
);

export const RemoteRecordableEventsLayer = Layer.effect(
  RecordableEvents,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return RecordableEvents.of({
      list: () => remote(client["RecordableEvents.list"]()),
      create: ({ input }) => remote(client["RecordableEvents.create"](input)),
      update: ({ input }) => remote(client["RecordableEvents.update"](input)),
      archive: ({ input }) => remote(client["RecordableEvents.archive"](input)),
      unarchive: ({ input }) =>
        remote(client["RecordableEvents.unarchive"](input)),
    });
  })
);
