import { iconTileSize } from "@/components/ui/icon-tile";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Plus,
  type LucideIcon,
} from "lucide-react-native";
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";

export type RowChevron = "right" | "down" | "up" | "none";

export function Row({
  accessibilityHint,
  accessibilityLabel,
  alert,
  below,
  chevron,
  detail,
  detailLines,
  dimmed = false,
  disabled = false,
  divider,
  expanded,
  leading,
  marker,
  meta,
  metaIcon: MetaIcon,
  metaIconColor = color.textMuted,
  onPress,
  title,
  titleColor,
  titleStyle,
  topAligned = false,
  trailing,
  unit,
  value,
  valueColor,
}: {
  readonly accessibilityHint?: string;
  readonly accessibilityLabel?: string;
  readonly alert?: string | null;
  readonly below?: ReactNode;
  readonly chevron?: RowChevron;
  readonly detail?: string | null;
  readonly detailLines?: number;
  readonly dimmed?: boolean;
  readonly disabled?: boolean;
  readonly divider: boolean;
  readonly expanded?: boolean;
  readonly leading?: ReactNode;
  readonly marker?: string;
  readonly meta?: string | null;
  readonly metaIcon?: LucideIcon;
  readonly metaIconColor?: string;
  readonly onPress?: () => void;
  readonly title: string;
  readonly titleColor?: string;
  readonly titleStyle?: StyleProp<TextStyle>;
  readonly topAligned?: boolean;
  readonly trailing?: ReactNode;
  readonly unit?: string;
  readonly value?: string | null;
  readonly valueColor?: string;
}) {
  const hasDetail =
    (detail !== undefined && detail !== null) ||
    (alert !== undefined && alert !== null);
  const shownChevron =
    chevron ??
    (onPress !== undefined && trailing === undefined ? "right" : "none");
  const body = (
    <>
      {leading}
      {marker === undefined ? null : (
        <View style={[styles.marker, { backgroundColor: marker }]} />
      )}
      <View style={[styles.copy, dimmed ? styles.dimmed : null]}>
        <Text
          style={[
            styles.title,
            titleColor === undefined ? null : { color: titleColor },
            titleStyle,
          ]}
        >
          {title}
        </Text>
        {hasDetail ? (
          <Text numberOfLines={detailLines} style={styles.detail}>
            {detail ?? ""}
            {alert === undefined || alert === null ? null : (
              <Text style={styles.alert}>
                {detail === undefined || detail === null ? "" : " · "}
                {alert}
              </Text>
            )}
          </Text>
        ) : null}
        {meta === undefined || meta === null ? null : MetaIcon === undefined ? (
          <Text style={styles.meta}>{meta}</Text>
        ) : (
          <View style={styles.metaLine}>
            <MetaIcon color={metaIconColor} size={14} strokeWidth={2} />
            <Text style={[styles.meta, styles.metaText]}>{meta}</Text>
          </View>
        )}
      </View>
      {value === undefined || value === null ? null : (
        <Text
          numberOfLines={1}
          style={[
            styles.value,
            valueColor === undefined ? null : { color: valueColor },
          ]}
        >
          {value}
          {unit === undefined ? null : <Text style={styles.unit}> {unit}</Text>}
        </Text>
      )}
      {trailing}
      {shownChevron === "right" ? (
        <ChevronRight color={color.textSubtle} size={16} strokeWidth={2} />
      ) : shownChevron === "down" ? (
        <ChevronDown color={color.textSubtle} size={16} strokeWidth={2} />
      ) : shownChevron === "up" ? (
        <ChevronUp color={color.textSubtle} size={16} strokeWidth={2} />
      ) : null}
    </>
  );
  const mainStyle = [
    styles.main,
    hasDetail ? styles.mainDetail : null,
    topAligned ? styles.top : null,
  ];

  return (
    <View style={divider ? styles.divider : null}>
      {onPress === undefined ? (
        <View
          accessibilityLabel={accessibilityLabel}
          accessible={accessibilityLabel !== undefined}
          style={mainStyle}
        >
          {body}
        </View>
      ) : (
        <Pressable
          accessibilityHint={accessibilityHint}
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityRole="button"
          accessibilityState={
            expanded === undefined ? { disabled } : { disabled, expanded }
          }
          disabled={disabled}
          onPress={onPress}
          style={({ pressed }) => [mainStyle, pressed ? styles.pressed : null]}
        >
          {body}
        </Pressable>
      )}
      {below === undefined || below === null ? null : (
        <View
          style={[
            styles.below,
            leading === undefined ? null : styles.belowIndented,
          ]}
        >
          {below}
        </View>
      )}
    </View>
  );
}

export function RowAdd({ label = "Add" }: { readonly label?: string }) {
  return (
    <View style={styles.add}>
      <Plus color={color.accent} size={17} strokeWidth={2.2} />
      <Text style={styles.addLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  main: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  mainDetail: {
    minHeight: layout.itemRowHeight,
  },
  top: {
    alignItems: "flex-start",
    paddingVertical: spacing.md,
  },
  marker: {
    width: layout.portionMarker,
    height: layout.portionMarker,
    borderRadius: radius.xs,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs + 1,
  },
  dimmed: {
    opacity: 0.55,
  },
  title: {
    ...textStyle.bodyStrong,
  },
  detail: {
    ...textStyle.small,
  },
  alert: {
    color: color.targetExceeded,
  },
  meta: {
    ...textStyle.small,
    color: color.text,
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  metaText: {
    minWidth: 0,
    flexShrink: 1,
  },
  value: {
    ...textStyle.number,
    flexShrink: 0,
  },
  unit: {
    ...textStyle.caption,
    fontWeight: textStyle.small.fontWeight,
  },
  below: {
    gap: spacing.md,
    paddingBottom: spacing.lg,
  },
  belowIndented: {
    marginLeft: iconTileSize + spacing.md,
  },
  pressed: {
    opacity: 0.72,
  },
  add: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 1,
  },
  addLabel: {
    ...textStyle.action,
  },
});
