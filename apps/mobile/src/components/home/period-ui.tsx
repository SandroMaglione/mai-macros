import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import type { SurfaceTone } from "@/components/ui/surface";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { router } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Plus,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function PeriodLoading({ message }: { readonly message: string }) {
  return (
    <View style={styles.status}>
      <LoadingView message={message} />
    </View>
  );
}

export function PeriodFailed({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.status}>
      <Notice message={message} title="Could not load" tone="danger" />
      <Button onPress={onRetry} variant="secondary">
        Try again
      </Button>
    </View>
  );
}

export function PeriodNoPlans({ dateKey }: { readonly dateKey: string }) {
  return (
    <PeriodEmpty
      action={
        <Button
          icon={Plus}
          onPress={() => {
            router.push({ pathname: "/plans/new", params: { dateKey } });
          }}
        >
          Create plan
        </Button>
      }
      message="A meal plan sets the targets these trends are measured against."
      title="No meal plan yet"
    />
  );
}

export function PeriodEmpty({
  action,
  icon: Icon,
  message,
  title,
}: {
  readonly action?: ReactNode;
  readonly icon?: LucideIcon;
  readonly message: string;
  readonly title: string;
}) {
  return (
    <View style={styles.empty}>
      {Icon === undefined ? null : (
        <View style={styles.emptyIcon}>
          <Icon color={color.textMuted} size={26} strokeWidth={1.8} />
        </View>
      )}
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        {title}
      </Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {action === undefined ? null : (
        <View style={styles.emptyAction}>{action}</View>
      )}
    </View>
  );
}

export function Card({ children }: { readonly children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function SectionLink({
  accessibilityHint,
  aside,
  onPress,
  title,
}: {
  readonly accessibilityHint: string;
  readonly aside?: ReactNode;
  readonly onPress: () => void;
  readonly title: string;
}) {
  return (
    <View style={styles.sectionLinkRow}>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={title}
        accessibilityRole="button"
        hitSlop={spacing.xs}
        onPress={onPress}
        style={({ pressed }) => [
          styles.sectionLink,
          pressed ? styles.pressed : null,
        ]}
      >
        <Text numberOfLines={1} style={styles.sectionLinkTitle}>
          {title}
        </Text>
        <ChevronRight color={color.text} size={16} strokeWidth={2} />
      </Pressable>
      {aside}
    </View>
  );
}

export function BigValue({
  accessibilityLabel,
  tone = "default",
  unit,
  value,
}: {
  readonly accessibilityLabel?: string;
  readonly tone?: "default" | "muted";
  readonly unit: string;
  readonly value: string;
}) {
  return (
    <Text
      accessibilityLabel={accessibilityLabel}
      maxFontSizeMultiplier={1.3}
      numberOfLines={1}
      style={[styles.bigValue, tone === "muted" ? styles.bigMuted : null]}
    >
      {value}
      <Text style={styles.bigUnit}> {unit}</Text>
    </Text>
  );
}

export function WeightDelta({
  label,
  valueKilograms,
}: {
  readonly label: string;
  readonly valueKilograms: number;
}) {
  const rounded = Math.round(valueKilograms * 10) / 10;
  const Icon = rounded < 0 ? ArrowDownRight : ArrowUpRight;

  return (
    <View accessible accessibilityLabel={label} style={styles.delta}>
      {rounded === 0 ? null : (
        <Icon color={color.cool} size={18} strokeWidth={2} />
      )}
      <Text style={styles.deltaText}>{label}</Text>
    </View>
  );
}

export function StatPair({
  children,
}: {
  readonly children: readonly [ReactNode, ReactNode];
}) {
  return (
    <View style={styles.statPair}>
      <View style={styles.statCell}>{children[0]}</View>
      <View style={[styles.statCell, styles.statCellRuled]}>{children[1]}</View>
    </View>
  );
}

export function Stat({
  accessibilityHint,
  label,
  onPress,
  tone = "default",
  value,
}: {
  readonly accessibilityHint?: string;
  readonly label: string;
  readonly onPress?: () => void;
  readonly tone?: "default" | "muted";
  readonly value: string;
}) {
  const content = (
    <>
      <Text numberOfLines={1} style={styles.statLabel}>
        {label}
      </Text>
      <Text
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.4}
        minimumFontScale={0.7}
        numberOfLines={1}
        style={[styles.statValue, tone === "muted" ? styles.statMuted : null]}
      >
        {value}
      </Text>
    </>
  );

  return onPress === undefined ? (
    <View accessible accessibilityLabel={`${label}, ${value}`}>
      {content}
    </View>
  ) : (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={`${label}, ${value}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.statPress,
        pressed ? styles.pressed : null,
      ]}
    >
      {content}
    </Pressable>
  );
}

const attentionTones = {
  cool: {
    background: color.coolSoft,
    icon: color.cool,
    detail: color.textMuted,
  },
  warm: {
    background: color.warmSoft,
    icon: color.warm,
    detail: color.warmMuted,
  },
} as const satisfies Record<
  Extract<SurfaceTone, "cool" | "warm">,
  {
    readonly background: string;
    readonly detail: string;
    readonly icon: string;
  }
>;

export function AttentionCard({
  accessibilityHint,
  action,
  detail,
  icon: Icon,
  onPress,
  title,
  tone = "warm",
}: {
  readonly accessibilityHint: string;
  readonly action?: ReactNode;
  readonly detail: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
  readonly title: string;
  readonly tone?: "cool" | "warm";
}) {
  const palette = attentionTones[tone];

  return (
    <View style={[styles.attention, { backgroundColor: palette.background }]}>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={`${title}, ${detail}`}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          styles.attentionMain,
          pressed ? styles.pressed : null,
        ]}
      >
        <Icon color={palette.icon} size={22} strokeWidth={1.8} />
        <View style={styles.attentionCopy}>
          <Text numberOfLines={1} style={styles.attentionTitle}>
            {title}
          </Text>
          <Text
            numberOfLines={2}
            style={[styles.attentionDetail, { color: palette.detail }]}
          >
            {detail}
          </Text>
        </View>
        {action === undefined ? (
          <ChevronRight color={palette.icon} size={20} strokeWidth={1.8} />
        ) : null}
      </Pressable>
      {action}
    </View>
  );
}

export function TextAction({
  accessibilityLabel,
  disabled = false,
  label,
  onPress,
  tone = "accent",
}: {
  readonly accessibilityLabel: string;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: "accent" | "warm";
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.textAction,
        disabled ? styles.disabled : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text
        style={[
          styles.textActionLabel,
          tone === "warm" ? styles.textActionWarm : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function LegendDash({ label }: { readonly label: string }) {
  return (
    <View style={styles.legend}>
      <View style={styles.legendDash} />
      <Text numberOfLines={1} style={styles.legendText}>
        {label}
      </Text>
    </View>
  );
}

export const periodStyles = StyleSheet.create({
  lined: {
    borderTopColor: color.rule,
    borderTopWidth: 1,
    paddingTop: spacing.xl,
  },
  caption: {
    ...textStyle.caption,
  },
  pressed: {
    opacity: 0.72,
  },
  divider: {
    borderTopColor: color.hairline,
    borderTopWidth: 1,
  },
  mutedSmall: {
    ...textStyle.caption,
    fontVariant: ["tabular-nums"],
  },
});

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    padding: spacing.md,
  },
  status: {
    minHeight: 300,
    justifyContent: "center",
    gap: spacing.lg,
  },
  empty: {
    minHeight: 300,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.huge,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  emptyTitle: {
    ...textStyle.title2,
    textAlign: "center",
  },
  emptyMessage: {
    ...textStyle.small,
    textAlign: "center",
  },
  emptyAction: {
    alignSelf: "stretch",
    marginTop: spacing.lg,
  },
  sectionLinkRow: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  sectionLink: {
    minHeight: layout.minTapTarget,
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  sectionLinkTitle: {
    ...textStyle.heading,
    flexShrink: 1,
  },
  bigValue: {
    ...textStyle.hero,
  },
  bigMuted: {
    color: color.textMuted,
  },
  bigUnit: {
    ...textStyle.heading,
    color: color.textMuted,
    fontWeight: textStyle.body.fontWeight,
  },
  delta: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  deltaText: {
    ...textStyle.bodyStrong,
    color: color.cool,
    fontVariant: ["tabular-nums"],
  },
  statPair: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  statCell: {
    minWidth: 0,
    flex: 1,
  },
  statCellRuled: {
    borderLeftColor: color.rule,
    borderLeftWidth: 1,
    paddingLeft: spacing.xxl,
  },
  statPress: {
    minHeight: layout.minTapTarget,
  },
  statLabel: {
    ...textStyle.small,
    marginBottom: spacing.xs,
  },
  statValue: {
    ...textStyle.title2,
    fontVariant: ["tabular-nums"],
  },
  statMuted: {
    color: color.textMuted,
  },
  attention: {
    minHeight: layout.controlHeight + spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingRight: spacing.sm,
  },
  attentionMain: {
    minHeight: layout.controlHeight + spacing.md,
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
  },
  attentionCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  attentionTitle: {
    ...textStyle.bodyStrong,
  },
  attentionDetail: {
    ...textStyle.small,
  },
  textAction: {
    minWidth: layout.minTapTarget,
    minHeight: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  textActionLabel: {
    ...textStyle.action,
  },
  textActionWarm: {
    color: color.warm,
  },
  disabled: {
    opacity: 0.45,
  },
  legend: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  legendDash: {
    width: 16,
    borderTopWidth: 2,
    borderStyle: "dashed",
    borderColor: color.textMuted,
  },
  legendText: {
    ...textStyle.caption,
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.72,
  },
});
