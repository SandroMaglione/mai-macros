import { describe, expect, it } from "@effect/vitest";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect } from "effect";

import {
  SheetPresenceEvents,
  SheetPresenceMachine,
} from "@/machines/sheet-presence-machine";

describe("SheetPresenceMachine", () => {
  it.effect("keeps the sheet mounted from showing until it has slid away", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(SheetPresenceMachine, {
        events: [
          SheetPresenceEvents.Shown(),
          SheetPresenceEvents.Hidden(),
          SheetPresenceEvents.Shown(),
        ],
      });

      yield* MachineTest.verify(SheetPresenceMachine, trace);
      expect(trace.initial.startingState.value.mounted).toBe(false);
      expect(trace.steps.map(({ after }) => after.value.mounted)).toEqual([
        true,
        false,
        true,
      ]);

      const coverage = MachineTest.coverage(SheetPresenceMachine, trace);
      expect(coverage.transitions.definitions.missing).toBe(0);
    })
  );
});
