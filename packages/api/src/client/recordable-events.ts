import {
  RecordableEvents,
  RecordableEventsInputSchemas,
} from "@mai/event-tracking/services/recordable-events";
import { EventTrackingStoreError } from "@mai/event-tracking/services/store";
import { Effect, Layer } from "effect";

import { MaiRpcClient } from "./rpc-client.ts";
import { asStoreFailure, sendValid } from "./transport.ts";

const remote = asStoreFailure(
  (cause) => new EventTrackingStoreError({ cause })
);

export const RemoteRecordableEventsLayer = Layer.effect(
  RecordableEvents,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return RecordableEvents.of({
      list: () => remote(client["RecordableEvents.list"]()),
      create: ({ input }) =>
        remote(
          sendValid({
            schema: RecordableEventsInputSchemas.create,
            input,
            send: () => client["RecordableEvents.create"](input),
          })
        ),
      update: ({ input }) =>
        remote(
          sendValid({
            schema: RecordableEventsInputSchemas.update,
            input,
            send: () => client["RecordableEvents.update"](input),
          })
        ),
      archive: ({ input }) =>
        remote(
          sendValid({
            schema: RecordableEventsInputSchemas.archive,
            input,
            send: () => client["RecordableEvents.archive"](input),
          })
        ),
      unarchive: ({ input }) =>
        remote(
          sendValid({
            schema: RecordableEventsInputSchemas.unarchive,
            input,
            send: () => client["RecordableEvents.unarchive"](input),
          })
        ),
    });
  })
);
