import {
  color,
  control,
  layout,
  radius,
  spacing,
  textStyle,
} from "@/theme/tokens";
import { useMachine } from "@/hooks/use-machine";
import {
  InputSelectDialogEvents,
  InputSelectDialogMachine,
  InputSelectDialogStates,
} from "@/machines/input-select-machine";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Check, ChevronDown } from "lucide-react-native";
import {
  ActionSheetIOS,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

export type InputSelectOption<Value extends string> = {
  readonly accessibilityLabel?: string;
  readonly label: string;
  readonly value: Value;
};

export function InputSelect<Value extends string>({
  disabled = false,
  onSelect,
  options,
  selectedValue,
  triggerLabel,
  title,
  variant = "default",
}: {
  readonly disabled?: boolean;
  readonly onSelect: (value: Value) => void;
  readonly options: readonly InputSelectOption<Value>[];
  readonly selectedValue: Value;
  readonly triggerLabel?: string;
  readonly title: string;
  readonly variant?: "default" | "header" | "button";
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(InputSelectDialogMachine)
  );
  const selectedOption =
    options.find((option) => option.value === selectedValue) ?? options[0];
  const close = () => {
    send(InputSelectDialogEvents.Close());
  };
  const open = () => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          cancelButtonIndex: options.length,
          options: [...options.map((option) => option.label), "Cancel"],
          title,
          userInterfaceStyle: "dark",
        },
        (buttonIndex) => {
          const option = options[buttonIndex];

          if (option !== undefined) {
            onSelect(option.value);
          }
        }
      );
      return;
    }

    send(InputSelectDialogEvents.Open());
  };

  if (options.length <= 1) {
    return (
      <View
        accessibilityLabel={
          selectedOption?.accessibilityLabel ??
          `${title}, ${selectedOption?.label ?? selectedValue}`
        }
        accessible
        style={[
          styles.selector,
          variant === "header" ? styles.selectorHeader : null,
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.selectorLabel,
            styles.selectorLabelStatic,
            variant === "header" ? styles.selectorLabelHeader : null,
          ]}
        >
          {triggerLabel ?? selectedOption?.label ?? selectedValue}
        </Text>
      </View>
    );
  }

  return (
    <>
      <Pressable
        accessibilityLabel={
          selectedOption?.accessibilityLabel ??
          `${title}, ${selectedOption?.label ?? selectedValue}`
        }
        accessibilityRole="button"
        disabled={disabled}
        hitSlop={spacing.sm}
        onPress={open}
        style={({ pressed }) => [
          styles.selector,
          variant === "header" ? styles.selectorHeader : null,
          variant === "button" ? styles.selectorButton : null,
          pressed && !disabled
            ? variant === "header"
              ? styles.selectorHeaderPressed
              : variant === "button"
                ? styles.selectorButtonPressed
                : styles.selectorPressed
            : null,
          disabled ? styles.selectorDisabled : null,
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.selectorLabel,
            variant === "header" ? styles.selectorLabelHeader : null,
            variant === "button" ? styles.selectorLabelButton : null,
          ]}
        >
          {triggerLabel ?? selectedOption?.label ?? selectedValue}
        </Text>
        <ChevronDown
          color={
            variant === "header"
              ? color.white
              : variant === "button"
                ? color.textMuted
                : color.accent
          }
          size={variant === "button" ? control.iconSize.compact : 14}
          strokeWidth={variant === "button" ? 2 : 3}
        />
      </Pressable>

      <Modal
        animationType="fade"
        onRequestClose={close}
        transparent
        visible={InputSelectDialogStates.matches(snapshot, "Open")}
      >
        <Pressable
          accessibilityRole="button"
          onPress={close}
          style={styles.dialogBackdrop}
        >
          <View style={styles.dialog} onStartShouldSetResponder={() => true}>
            <Text style={styles.dialogTitle}>{title}</Text>
            <ScrollView
              contentContainerStyle={styles.dialogOptions}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {options.map((option) => {
                const selected = option.value === selectedValue;

                return (
                  <Pressable
                    accessibilityLabel={
                      option.accessibilityLabel ?? option.label
                    }
                    accessibilityRole="button"
                    key={option.value}
                    onPress={() => {
                      onSelect(option.value);
                      close();
                    }}
                    style={({ pressed }) => [
                      styles.dialogOption,
                      selected ? styles.dialogOptionSelected : null,
                      pressed ? styles.dialogOptionPressed : null,
                    ]}
                  >
                    <Text style={styles.dialogOptionLabel}>{option.label}</Text>
                    {selected ? (
                      <Check color={color.accent} size={18} strokeWidth={3} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  selector: {
    minWidth: layout.minTapTarget,
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.xs,
    borderRadius: radius.xs,
    paddingHorizontal: spacing.sm,
  },
  selectorPressed: {
    backgroundColor: color.surfaceRaised,
  },
  selectorHeader: {
    minWidth: layout.minTapTarget + spacing.xl,
    backgroundColor: color.pressedOverlay,
  },
  selectorHeaderPressed: {
    backgroundColor: color.pressedOverlayStrong,
  },
  selectorButton: {
    minHeight: layout.compactControlHeight,
    gap: spacing.sm,
    borderWidth: control.borderWidth,
    borderColor: color.controlBorder,
    borderRadius: control.radius,
    paddingLeft: spacing.md,
    paddingRight: spacing.md,
    backgroundColor: color.surface,
  },
  selectorButtonPressed: {
    opacity: 0.82,
  },
  selectorDisabled: {
    opacity: 0.5,
  },
  selectorLabel: {
    ...textStyle.small,
    color: color.accent,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  selectorLabelStatic: {
    color: color.textMuted,
  },
  selectorLabelHeader: {
    color: color.white,
  },
  selectorLabelButton: {
    color: color.text,
  },
  dialogBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: color.overlay,
  },
  dialog: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    maxHeight: "80%",
    alignSelf: "center",
    gap: spacing.md,
    borderRadius: radius.card + spacing.xs,
    padding: spacing.lg,
    backgroundColor: color.sheet,
  },
  dialogTitle: {
    ...textStyle.title2,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  dialogOptions: {
    gap: spacing.xs,
  },
  dialogOption: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
  },
  dialogOptionSelected: {
    backgroundColor: color.accentSoft,
  },
  dialogOptionPressed: {
    opacity: 0.86,
  },
  dialogOptionLabel: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
});
