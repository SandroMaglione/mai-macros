import { describe, expect, it } from "@effect/vitest";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Option } from "effect";

import {
  PeriodMenuEvents,
  PeriodMenuMachine,
  PeriodMenuStates,
} from "@/machines/period-menu-machine";

describe("PeriodMenuMachine", () => {
  it.effect("opens the view menu, steps the date picker and closes", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(PeriodMenuMachine, {
        events: [
          PeriodMenuEvents.ChooseDate(),
          PeriodMenuEvents.Open(),
          PeriodMenuEvents.Close(),
          PeriodMenuEvents.Open(),
          PeriodMenuEvents.ChooseDate(),
          PeriodMenuEvents.PreviousMonth(),
          PeriodMenuEvents.PreviousMonth(),
          PeriodMenuEvents.NextMonth(),
          PeriodMenuEvents.Close(),
        ],
      });

      yield* MachineTest.verify(PeriodMenuMachine, trace);
      expect(
        trace.steps.map(({ after }) =>
          PeriodMenuStates.matches(after, "Calendar")
            ? PeriodMenuStates.get(after, "Calendar").pipe(
                Option.map(({ monthOffset }) => `Calendar ${monthOffset}`),
                Option.getOrElse(() => "Calendar")
              )
            : PeriodMenuStates.matches(after, "Menu")
              ? "Menu"
              : "Closed"
        )
      ).toEqual([
        "Closed",
        "Menu",
        "Closed",
        "Menu",
        "Calendar 0",
        "Calendar -1",
        "Calendar -2",
        "Calendar -1",
        "Closed",
      ]);

      const coverage = MachineTest.coverage(PeriodMenuMachine, trace);
      expect(coverage.transitions.definitions.missing).toBe(0);
      expect(coverage.states.activation.missing).toBe(0);
    })
  );
});
