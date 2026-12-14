import { Machine } from "@typeonce/effect-machine";
import { Schema } from "effect";

export const PeriodMenuStates = Machine.state({
  states: {
    Closed: {},
    Menu: {},
    Calendar: { fields: { monthOffset: Schema.Int } },
  },
});

export const PeriodMenuEvents = Machine.events({
  ChooseDate: {},
  Close: {},
  NextMonth: {},
  Open: {},
  PreviousMonth: {},
});

export const PeriodMenuMachine = Machine.make({
  id: "PeriodMenu",
  root: PeriodMenuStates,
  events: PeriodMenuEvents,
}).handle({
  initial: { target: "Closed" },
  states: {
    Closed: { on: { Open: { target: "Menu" } } },
    Menu: {
      on: {
        ChooseDate: { target: "Calendar", data: { monthOffset: 0 } },
        Close: { target: "Closed" },
      },
    },
    Calendar: {
      on: {
        Close: { target: "Closed" },
        NextMonth: {
          update: {
            Calendar: ({ state }) => ({ monthOffset: state.monthOffset + 1 }),
          },
        },
        PreviousMonth: {
          update: {
            Calendar: ({ state }) => ({ monthOffset: state.monthOffset - 1 }),
          },
        },
      },
    },
  },
});
