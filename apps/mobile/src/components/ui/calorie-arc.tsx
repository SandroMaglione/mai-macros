import { color, spacing, textStyle } from "@/theme/tokens";
import {
  Canvas,
  Circle,
  LinearGradient,
  Path,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { StyleSheet, Text, View } from "react-native";

const arcWidth = 248;
const arcHeight = 215;
const arcCenter = { x: 124, y: 124 } as const;
const arcRadius = 108;
const arcStroke = 17;
const arcStartAngle = 150;
const arcSweep = 240;
const tickCount = 40;
const valueWidth = 124;

const arcOval = Skia.XYWHRect(
  arcCenter.x - arcRadius,
  arcCenter.y - arcRadius,
  arcRadius * 2,
  arcRadius * 2
);

const trackPath = Skia.PathBuilder.Make()
  .addArc(arcOval, arcStartAngle, arcSweep)
  .detach();

const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
  const major = index % 5 === 0;
  const angle =
    ((arcStartAngle + (arcSweep / tickCount) * index) * Math.PI) / 180;
  const outer = 96;
  const inner = major ? 90 : 93;

  return {
    major,
    path: Skia.PathBuilder.Make()
      .moveTo(
        arcCenter.x + Math.cos(angle) * outer,
        arcCenter.y + Math.sin(angle) * outer
      )
      .lineTo(
        arcCenter.x + Math.cos(angle) * inner,
        arcCenter.y + Math.sin(angle) * inner
      )
      .detach(),
  };
});

export function CalorieArc({
  accessibilityLabel,
  caption,
  label,
  progress,
  tone,
  value,
}: {
  readonly accessibilityLabel: string;
  readonly caption: string | null;
  readonly label: string;
  readonly progress: number | null;
  readonly tone: "normal" | "over" | "muted";
  readonly value: string;
}) {
  const clamped = progress === null ? 0 : Math.max(0, Math.min(1, progress));
  const sweep = arcSweep * clamped;
  const endAngle = ((arcStartAngle + sweep) * Math.PI) / 180;
  const progressPath = Skia.PathBuilder.Make()
    .addArc(arcOval, arcStartAngle, Math.max(sweep, 0.01))
    .detach();
  const gradientColors =
    tone === "over"
      ? [color.targetExceeded, color.targetExceeded]
      : tone === "muted"
        ? [color.textSubtle, color.textSubtle]
        : [color.arcStart, color.arcEnd];

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="progressbar"
      accessibilityValue={
        progress === null
          ? undefined
          : { max: 100, min: 0, now: Math.round(clamped * 100) }
      }
      style={styles.root}
    >
      <Canvas style={styles.canvas}>
        <Path
          color={color.arcTrack}
          path={trackPath}
          strokeCap="round"
          strokeWidth={arcStroke}
          style="stroke"
        />
        {ticks.map((tick, index) => (
          <Path
            color={color.arcTick}
            key={index}
            path={tick.path}
            strokeWidth={tick.major ? 1.5 : 1}
            style="stroke"
          />
        ))}
        {clamped > 0 ? (
          <Path
            path={progressPath}
            strokeCap="round"
            strokeWidth={arcStroke}
            style="stroke"
          >
            <LinearGradient
              colors={gradientColors}
              end={vec(arcWidth, 0)}
              start={vec(0, 0)}
            />
          </Path>
        ) : null}
        {clamped > 0 && clamped < 1 ? (
          <Circle
            color={color.arcKnob}
            cx={arcCenter.x + Math.cos(endAngle) * arcRadius}
            cy={arcCenter.y + Math.sin(endAngle) * arcRadius}
            r={4}
          />
        ) : null}
      </Canvas>
      <View style={styles.copy}>
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.3}
          minimumFontScale={0.5}
          numberOfLines={1}
          style={[styles.value, tone === "over" ? styles.valueOver : null]}
        >
          {value}
        </Text>
        <Text
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={[styles.label, tone === "over" ? styles.labelOver : null]}
        >
          {label}
        </Text>
        {caption === null ? null : (
          <Text
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            style={styles.caption}
          >
            {caption}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: arcWidth,
    height: arcHeight,
    alignSelf: "center",
  },
  canvas: {
    width: arcWidth,
    height: arcHeight,
  },
  copy: {
    position: "absolute",
    top: 55,
    right: 44,
    left: 44,
    alignItems: "center",
  },
  value: {
    ...textStyle.display,
    width: valueWidth,
    textAlign: "center",
  },
  valueOver: {
    color: color.targetExceeded,
  },
  label: {
    ...textStyle.body,
    color: color.arcLabel,
    marginTop: spacing.xxs,
    textAlign: "center",
  },
  labelOver: {
    color: color.targetExceeded,
  },
  caption: {
    ...textStyle.small,
    marginTop: spacing.lg,
    textAlign: "center",
  },
});
