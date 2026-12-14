import { Machine } from "@typeonce/effect-machine";
import { Schema } from "effect";

export const SheetPresenceStates = Machine.state({
  fields: { mounted: Schema.Boolean },
});

export const SheetPresenceEvents = Machine.events({
  Hidden: {},
  Shown: {},
});

export const SheetPresenceMachine = Machine.make({
  id: "SheetPresence",
  root: SheetPresenceStates,
  events: SheetPresenceEvents,
}).handle({
  root: () => ({ mounted: false }),
  on: {
    Hidden: { update: { root: () => ({ mounted: false }) } },
    Shown: { update: { root: () => ({ mounted: true }) } },
  },
});
