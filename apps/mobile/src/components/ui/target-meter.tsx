import { color, layout, radius } from "@/theme/tokens";
import type { Reporting } from "@mai/nutrition";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";

const meterSizes = {
  energy: { height: 16, radius: radius.xs, tick: 26 },
  macro: { height: layout.meterHeight, radius: radius.xs / 2, tick: 16 },
} as const;

export type TargetMeterSize = keyof typeof meterSizes;

export function TargetMeter({
  colorValue,
  estimated,
  size = "macro",
  target,
  total,
}: {
  readonly colorValue: string;
  readonly estimated: number;
  readonly size?: TargetMeterSize;
  readonly target: Reporting.NutrientTarget | undefined;
  readonly total: number;
}) {
  if (target === undefined || target.amount <= 0) {
    return null;
  }

  const dimensions = meterSizes[size];
  const goal = target.amount;
  const consumed = Math.max(0, total);
  const recorded = Math.max(0, consumed - Math.max(0, estimated));
  const scale = Math.max(consumed, goal * 1.25);
  const excessColor =
    target.semantics === "minimum" &&
    target.upperBound !== undefined &&
    consumed <= target.upperBound
      ? color.targetReached
      : color.targetExceeded;
  const segments = [
    {
      colorValue,
      hatched: false,
      key: "within",
      value: Math.min(recorded, goal),
    },
    {
      colorValue,
      hatched: true,
      key: "within-estimated",
      value: Math.max(0, Math.min(consumed, goal) - Math.min(recorded, goal)),
    },
    {
      colorValue: excessColor,
      hatched: false,
      key: "excess",
      value: Math.max(0, recorded - goal),
    },
    {
      colorValue: excessColor,
      hatched: true,
      key: "excess-estimated",
      value: Math.max(0, consumed - Math.max(recorded, goal)),
    },
  ].filter((segment) => segment.value > 0);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: dimensions.tick, justifyContent: "center" }}
    >
      <View
        style={[
          styles.track,
          { borderRadius: dimensions.radius, height: dimensions.height },
        ]}
      >
        {segments.map((segment) => (
          <View
            key={segment.key}
            style={{
              backgroundColor: segment.colorValue,
              width: `${(segment.value / scale) * 100}%`,
            }}
          >
            {segment.hatched ? (
              <Svg height="100%" width="100%">
                <Defs>
                  <Pattern
                    height={5}
                    id={`hatch-${segment.key}`}
                    patternTransform="rotate(30)"
                    patternUnits="userSpaceOnUse"
                    width={5}
                  >
                    <Line
                      stroke={color.bg}
                      strokeOpacity={0.66}
                      strokeWidth={2}
                      x1={1}
                      x2={1}
                      y1={0}
                      y2={5}
                    />
                  </Pattern>
                </Defs>
                <Rect
                  fill={`url(#hatch-${segment.key})`}
                  height="100%"
                  width="100%"
                />
              </Svg>
            ) : null}
          </View>
        ))}
      </View>
      <View
        style={[
          styles.tickHalo,
          {
            height: dimensions.tick,
            left: `${(goal / scale) * 100}%`,
          },
        ]}
      >
        <View style={styles.tick} />
      </View>
    </View>
  );
}

const tickWidth = 2;

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    overflow: "hidden",
    backgroundColor: color.progressTrack,
  },
  tickHalo: {
    position: "absolute",
    top: 0,
    width: tickWidth + 2,
    marginLeft: -(tickWidth + 2) / 2,
    borderRadius: 2,
    padding: 1,
    backgroundColor: color.tickHalo,
  },
  tick: {
    flex: 1,
    borderRadius: tickWidth / 2,
    backgroundColor: color.meterTarget,
  },
});
