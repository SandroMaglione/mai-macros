import {
  color,
  estimatedNutrientOpacity,
  layout,
  radius,
} from "@/theme/tokens";
import { StyleSheet, View } from "react-native";

export function TargetMeter({
  colorValue,
  estimated,
  target,
  total,
}: {
  readonly colorValue: string;
  readonly estimated: number;
  readonly target: number | undefined;
  readonly total: number;
}) {
  const goal = target !== undefined && target > 0 ? target : undefined;
  const consumed = Math.max(0, total);
  const scale = Math.max(goal ?? 0, consumed);
  const within = goal === undefined ? consumed : Math.min(consumed, goal);
  const over = goal === undefined ? 0 : Math.max(0, consumed - goal);
  const recorded = Math.max(0, consumed - Math.max(0, estimated));
  const recordedShare = within > 0 ? Math.min(1, recorded / within) : 0;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.root}
    >
      <View style={styles.track}>
        <View
          style={[styles.within, { width: _share({ scale, value: within }) }]}
        >
          <View
            style={{
              backgroundColor: colorValue,
              width: `${recordedShare * 100}%`,
            }}
          />
          <View style={[styles.estimated, { backgroundColor: colorValue }]} />
        </View>
        {over > 0 ? (
          <View
            style={[styles.over, { width: _share({ scale, value: over }) }]}
          />
        ) : null}
      </View>
      {goal === undefined ? null : (
        <View
          style={[
            styles.tick,
            over > 0
              ? { left: _share({ scale, value: goal }) }
              : styles.tickAtEnd,
          ]}
        />
      )}
    </View>
  );
}

const tickWidth = 2;

function _share({
  scale,
  value,
}: {
  readonly scale: number;
  readonly value: number;
}): `${number}%` {
  return `${scale > 0 ? (value / scale) * 100 : 0}%`;
}

const styles = StyleSheet.create({
  root: {
    height: layout.meterTargetTick,
    justifyContent: "center",
  },
  track: {
    height: layout.meterHeight,
    flexDirection: "row",
    overflow: "hidden",
    borderRadius: radius.xs / 2,
    backgroundColor: color.progressTrack,
  },
  within: {
    height: "100%",
    flexDirection: "row",
  },
  estimated: {
    flex: 1,
    opacity: estimatedNutrientOpacity,
  },
  over: {
    height: "100%",
    marginLeft: tickWidth,
    backgroundColor: color.targetExceeded,
  },
  tick: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: tickWidth,
    marginLeft: -tickWidth / 2,
    borderRadius: tickWidth / 2,
    backgroundColor: color.meterTarget,
  },
  tickAtEnd: {
    right: 0,
    marginLeft: 0,
  },
});
