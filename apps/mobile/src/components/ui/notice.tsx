import { Button } from "@/components/ui/button";
import { color, radius, spacing, textStyle } from "@/theme/tokens";
import { RotateCcw } from "lucide-react-native";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type NoticeTone = "neutral" | "success" | "danger" | "warning";

export function Notice({
  message,
  style,
  title,
  tone = "neutral",
}: {
  readonly message: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly title?: string;
  readonly tone?: NoticeTone;
}) {
  return (
    <View style={[styles.root, toneStyles[tone], style]}>
      {title === undefined ? null : (
        <Text style={[styles.title, { color: toneText[tone] }]}>{title}</Text>
      )}
      <Text style={[styles.message, { color: toneText[tone] }]}>{message}</Text>
    </View>
  );
}

export function RetryNotice({
  message,
  onRetry,
  retryDisabled = false,
  title,
}: {
  readonly message: string;
  readonly onRetry: () => void;
  readonly retryDisabled?: boolean;
  readonly title: string;
}) {
  return (
    <View style={styles.retry}>
      <Notice message={message} title={title} tone="danger" />
      <Button
        disabled={retryDisabled}
        icon={RotateCcw}
        onPress={onRetry}
        variant="secondary"
      >
        Try again
      </Button>
    </View>
  );
}

const toneText: Record<NoticeTone, string> = {
  danger: color.dangerText,
  neutral: color.textMuted,
  success: color.successText,
  warning: color.warningText,
};

const styles = StyleSheet.create({
  root: {
    gap: spacing.xs,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + spacing.xxs,
  },
  title: {
    ...textStyle.bodyStrong,
  },
  retry: {
    gap: spacing.md,
  },
  message: {
    ...textStyle.small,
  },
});

const toneStyles = StyleSheet.create({
  neutral: {
    backgroundColor: color.surface,
  },
  success: {
    backgroundColor: color.successBg,
  },
  danger: {
    backgroundColor: color.dangerBg,
  },
  warning: {
    backgroundColor: color.warningBg,
  },
});
