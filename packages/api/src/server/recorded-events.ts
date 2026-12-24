import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { Effect } from "effect";

import { RecordedEventsRpcs } from "../rpc/recorded-events.ts";

export const RecordedEventsHandlers = RecordedEventsRpcs.toLayer(
  Effect.gen(function* () {
    const recordedEvents = yield* RecordedEvents;
    return RecordedEventsRpcs.of({
      "RecordedEvents.recordNow": (input) =>
        recordedEvents.recordNow({ input }),
      "RecordedEvents.recordOnPastDay": (input) =>
        recordedEvents.recordOnPastDay({ input }),
      "RecordedEvents.recordOnDay": (input) =>
        recordedEvents.recordOnDay({ input }),
      "RecordedEvents.recordManyOnPastDay": (input) =>
        recordedEvents.recordManyOnPastDay({ input }),
      "RecordedEvents.listRecent": (input) =>
        recordedEvents.listRecent({ input }),
      "RecordedEvents.listRange": (input) =>
        recordedEvents.listRange({ input }),
      "RecordedEvents.update": (input) => recordedEvents.update({ input }),
      "RecordedEvents.setTime": (input) => recordedEvents.setTime({ input }),
      "RecordedEvents.delete": (input) => recordedEvents.delete({ input }),
    });
  })
);
