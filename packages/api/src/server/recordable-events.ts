import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { Effect } from "effect";

import { RecordableEventsRpcs } from "../rpc/recordable-events.ts";

export const RecordableEventsHandlers = RecordableEventsRpcs.toLayer(
  Effect.gen(function* () {
    const recordableEvents = yield* RecordableEvents;
    return RecordableEventsRpcs.of({
      "RecordableEvents.list": () => recordableEvents.list(),
      "RecordableEvents.create": (input) => recordableEvents.create({ input }),
      "RecordableEvents.update": (input) => recordableEvents.update({ input }),
      "RecordableEvents.archive": (input) =>
        recordableEvents.archive({ input }),
      "RecordableEvents.unarchive": (input) =>
        recordableEvents.unarchive({ input }),
    });
  })
);
