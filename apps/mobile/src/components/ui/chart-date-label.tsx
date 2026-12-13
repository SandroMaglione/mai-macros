import { useMachine } from "@/hooks/use-machine";
import { ChartDateLabelMachine } from "@/machines/chart-date-label-machine";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import type { ReactNode } from "react";
import { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { ChartPressState } from "victory-native";

export type ChartSelectionPressState = Pick<
  ChartPressState<{ x: number; y: Record<string, number> }>,
  "isActive" | "matchedIndex" | "x"
>;

export function ChartSelection({
  children,
  pressState,
}: {
  readonly children: (dayIndex: number | null) => ReactNode;
  readonly pressState: ChartSelectionPressState;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(ChartDateLabelMachine)
  );
  const { isActive, matchedIndex, x } = pressState;
  useAnimatedReaction(
    () => (isActive.value && matchedIndex.value >= 0 ? x.value.value : null),
    (dayIndex, previous) => {
      if (dayIndex !== previous)
        scheduleOnRN(send, { _tag: "Select", dayIndex });
    }
  );

  return children(snapshot.value.dayIndex);
}
