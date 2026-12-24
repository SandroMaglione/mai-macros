import {
  RecordableEvent,
  RecordableEventId,
  RecordableEventName,
  TrackerKind,
} from "@mai/event-tracking/domain";
import {
  ArchivedRecordableEvent,
  CreatedRecordableEvent,
  InvalidTrackerAttributes,
  RecordableEventAlreadyArchived,
  RecordableEventNameAlreadyExists,
  RecordableEventNotArchived,
  RecordableEventNotFound,
  RecordableEventsInputSchemas,
  TrackerUnitNotAllowed,
  UnarchivedRecordableEvent,
  UpdatedRecordableEvent,
} from "@mai/event-tracking/services/recordable-events";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { RequiredScope } from "../scopes.ts";
import {
  EventTrackingStoreErrorWire,
  RecordableEventNameConflictWire,
  SchemaErrorWire,
  dataClass,
} from "../wire.ts";

const Store = EventTrackingStoreErrorWire;
const Invalid = SchemaErrorWire;
const payload = Schema.toEncoded;

export const RecordableEventNotFoundWire = dataClass({
  schema: Schema.TaggedStruct("RecordableEventNotFound", {
    recordableEventId: RecordableEventId,
  }),
  self: RecordableEventNotFound,
});

const RecordableEventNameAlreadyExistsWire = dataClass({
  schema: Schema.TaggedStruct("RecordableEventNameAlreadyExists", {
    name: RecordableEventName,
  }),
  self: RecordableEventNameAlreadyExists,
});

const RecordableEventAlreadyArchivedWire = dataClass({
  schema: Schema.TaggedStruct("RecordableEventAlreadyArchived", {
    recordableEventId: RecordableEventId,
  }),
  self: RecordableEventAlreadyArchived,
});

const RecordableEventNotArchivedWire = dataClass({
  schema: Schema.TaggedStruct("RecordableEventNotArchived", {
    recordableEventId: RecordableEventId,
  }),
  self: RecordableEventNotArchived,
});

const TrackerUnitNotAllowedWire = dataClass({
  schema: Schema.TaggedStruct("TrackerUnitNotAllowed", {
    kind: TrackerKind,
  }),
  self: TrackerUnitNotAllowed,
});

const InvalidTrackerAttributesWire = dataClass({
  schema: Schema.TaggedStruct("InvalidTrackerAttributes", {
    reason: Schema.String,
  }),
  self: InvalidTrackerAttributes,
});

const CreatedRecordableEventWire = dataClass({
  schema: Schema.TaggedStruct("CreatedRecordableEvent", {
    recordableEvent: RecordableEvent,
  }),
  self: CreatedRecordableEvent,
});

const UpdatedRecordableEventWire = dataClass({
  schema: Schema.TaggedStruct("UpdatedRecordableEvent", {
    previousRecordableEvent: RecordableEvent,
    recordableEvent: RecordableEvent,
  }),
  self: UpdatedRecordableEvent,
});

const ArchivedRecordableEventWire = dataClass({
  schema: Schema.TaggedStruct("ArchivedRecordableEvent", {
    previousRecordableEvent: RecordableEvent,
    recordableEvent: RecordableEvent,
  }),
  self: ArchivedRecordableEvent,
});

const UnarchivedRecordableEventWire = dataClass({
  schema: Schema.TaggedStruct("UnarchivedRecordableEvent", {
    previousRecordableEvent: RecordableEvent,
    recordableEvent: RecordableEvent,
  }),
  self: UnarchivedRecordableEvent,
});

export const RecordableEventsRpcs = RpcGroup.make(
  Rpc.make("RecordableEvents.list", {
    success: Schema.mutable(Schema.Array(RecordableEvent)),
    error: Store,
  }).annotate(RequiredScope, "read"),
  Rpc.make("RecordableEvents.create", {
    payload: payload(RecordableEventsInputSchemas.create),
    success: CreatedRecordableEventWire,
    error: Schema.Union([
      Store,
      RecordableEventNameAlreadyExistsWire,
      TrackerUnitNotAllowedWire,
      InvalidTrackerAttributesWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordableEvents.update", {
    payload: payload(RecordableEventsInputSchemas.update),
    success: UpdatedRecordableEventWire,
    error: Schema.Union([
      Store,
      RecordableEventNameAlreadyExistsWire,
      RecordableEventNotFoundWire,
      TrackerUnitNotAllowedWire,
      InvalidTrackerAttributesWire,
      Invalid,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordableEvents.archive", {
    payload: payload(RecordableEventsInputSchemas.archive),
    success: ArchivedRecordableEventWire,
    error: Schema.Union([
      RecordableEventAlreadyArchivedWire,
      RecordableEventNotFoundWire,
      Invalid,
      Store,
      RecordableEventNameConflictWire,
    ]),
  }).annotate(RequiredScope, "agent"),
  Rpc.make("RecordableEvents.unarchive", {
    payload: payload(RecordableEventsInputSchemas.unarchive),
    success: UnarchivedRecordableEventWire,
    error: Schema.Union([
      RecordableEventNotArchivedWire,
      RecordableEventNotFoundWire,
      Invalid,
      Store,
      RecordableEventNameConflictWire,
    ]),
  }).annotate(RequiredScope, "agent")
);
