import { color, radius } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

const tileTones = {
  accent: { background: color.accentSoft, icon: color.accent },
  cool: { background: color.coolSoft, icon: color.cool },
  danger: { background: color.dangerBg, icon: color.dangerText },
  neutral: { background: color.surface, icon: color.textMuted },
  ok: { background: color.okSoft, icon: color.ok },
  violet: { background: color.notRecordedBg, icon: color.notRecordedText },
  warm: { background: color.warmSoft, icon: color.warm },
} as const;

export type IconTileTone = keyof typeof tileTones;

export const iconTileSize = 40;

export function IconTile({
  icon: Icon,
  tone,
}: {
  readonly icon: LucideIcon;
  readonly tone: IconTileTone;
}) {
  return (
    <View
      style={[styles.root, { backgroundColor: tileTones[tone].background }]}
    >
      <Icon color={tileTones[tone].icon} size={21} strokeWidth={1.8} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: iconTileSize,
    height: iconTileSize,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
  },
});
