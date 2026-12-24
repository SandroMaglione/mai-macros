import {
  DateKey,
  RecordableEvent,
  RecordableEventId,
  RecordedEvent,
  RecordedEventId,
} from "@mai/event-tracking/domain";
import {
  DeletedRecordedEvent,
  InvalidRecordedEventDateRange,
  RecordableEventArchived,
  RecordedEventDateNotInPast,
  RecordedEventDoesNotFitTracker,
  RecordedEventNotFound,
  RecordedEventNow,
  RecordedEventOnDay,
  RecordedEventOnPastDay,
  RecordedEventsInputSchemas,
  RecordedEventsOnPastDay,
  UpdatedRecordedEvent,
} from "@mai/event-tracking/services/recorded-events";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  EventTrackingStoreErrorWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";
import { RecordableEventNotFoundWire } from "./recordable-events.ts";

const Store = EventTrackingStoreErrorWire;
const Invalid = SchemaErrorWire;
const payload = Schema.toEncoded;

const RecordableEventArchivedWire = dataClass({
  schema: Schema.TaggedStruct("RecordableEventArchived", {
    recordableEventId: RecordableEventId,
  }),
  self: RecordableEventArchived,
});

const RecordedEventDoesNotFitTrackerWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventDoesNotFitTracker", {
    recordableEventId: RecordableEventId,
    reason: Schema.String,
  }),
  self: RecordedEventDoesNotFitTracker,
});

const RecordedEventNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventNotFound", {
    recordedEventId: RecordedEventId,
  }),
  self: RecordedEventNotFound,
});

const RecordedEventDateNotInPastWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventDateNotInPast", {
    dateKey: DateKey,
    todayDateKey: DateKey,
  }),
  self: RecordedEventDateNotInPast,
});

const InvalidRecordedEventDateRangeWire = dataClass({
  schema: Schema.TaggedStruct("InvalidRecordedEventDateRange", {
    endDateKey: DateKey,
    startDateKey: DateKey,
  }),
  self: InvalidRecordedEventDateRange,
});

const RecordedEventNowWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventNow", {
    recordableEvent: RecordableEvent,
    recordedEvent: RecordedEvent,
  }),
  self: RecordedEventNow,
});

const RecordedEventOnPastDayWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventOnPastDay", {
    recordableEvent: RecordableEvent,
    recordedEvent: RecordedEvent,
  }),
  self: RecordedEventOnPastDay,
});

const RecordedEventOnDayWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventOnDay", {
    recordableEvent: RecordableEvent,
    recordedEvent: RecordedEvent,
  }),
  self: RecordedEventOnDay,
});

const RecordedEventsOnPastDayWire = dataClass({
  schema: Schema.TaggedStruct("RecordedEventsOnPastDay", {
    recordedEvents: Schema.Array(RecordedEvent),
  }),
  self: RecordedEventsOnPastDay,
});

const UpdatedRecordedEventWire = dataClass({
  schema: Schema.TaggedStruct("UpdatedRecordedEvent", {
    previousRecordedEvent: RecordedEvent,
    recordableEvent: RecordableEvent,
    recordedEvent: RecordedEvent,
  }),
  self: UpdatedRecordedEvent,
});

const DeletedRecordedEventWire = dataClass({
  schema: Schema.TaggedStruct("DeletedRecordedEvent", {
    recordedEvent: RecordedEvent,
  }),
  self: DeletedRecordedEvent,
});

export const RecordedEventsRpcs = RpcGroup.make(
  Rpc.make("RecordedEvents.recordNow", {
    payload: payload(RecordedEventsInputSchemas.recordNow),
    success: RecordedEventNowWire,
    error: Schema.Union([
      Store,
      RecordableEventArchivedWire,
      RecordableEventNotFoundWire,
      RecordedEventDoesNotFitTrackerWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.recordOnPastDay", {
    payload: payload(RecordedEventsInputSchemas.recordOnPastDay),
    success: RecordedEventOnPastDayWire,
    error: Schema.Union([
      Store,
      RecordableEventArchivedWire,
      RecordableEventNotFoundWire,
      RecordedEventDateNotInPastWire,
      RecordedEventDoesNotFitTrackerWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.recordOnDay", {
    payload: payload(RecordedEventsInputSchemas.recordOnDay),
    success: RecordedEventOnDayWire,
    error: Schema.Union([
      Store,
      RecordableEventArchivedWire,
      RecordableEventNotFoundWire,
      RecordedEventDoesNotFitTrackerWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.recordManyOnPastDay", {
    payload: payload(RecordedEventsInputSchemas.recordManyOnPastDay),
    success: RecordedEventsOnPastDayWire,
    error: Schema.Union([
      Store,
      RecordableEventArchivedWire,
      RecordableEventNotFoundWire,
      RecordedEventDateNotInPastWire,
      RecordedEventDoesNotFitTrackerWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.listRecent", {
    payload: payload(RecordedEventsInputSchemas.listRecent),
    success: Schema.mutable(Schema.Array(RecordedEvent)),
    error: Schema.Union([Store, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("RecordedEvents.listRange", {
    payload: payload(RecordedEventsInputSchemas.listRange),
    success: Schema.mutable(Schema.Array(RecordedEvent)),
    error: Schema.Union([Store, InvalidRecordedEventDateRangeWire, Invalid]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("RecordedEvents.update", {
    payload: payload(RecordedEventsInputSchemas.update),
    success: UpdatedRecordedEventWire,
    error: Schema.Union([
      Store,
      RecordableEventNotFoundWire,
      RecordedEventNotFoundWire,
      RecordedEventDoesNotFitTrackerWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.setTime", {
    payload: payload(RecordedEventsInputSchemas.setTime),
    success: UpdatedRecordedEventWire,
    error: Schema.Union([
      Store,
      RecordableEventNotFoundWire,
      RecordedEventNotFoundWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordedEvents.delete", {
    payload: payload(RecordedEventsInputSchemas.delete),
    success: DeletedRecordedEventWire,
    error: Schema.Union([Store, RecordedEventNotFoundWire, Invalid]),
  }).annotate(RequiredScope, "agent")
);
