import type { ControlSize } from "@/components/ui/button";
import { color, control, layout, spacing, textStyle } from "@/theme/tokens";
import { useRef, type ReactNode } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

type FieldProps = Omit<TextInputProps, "style"> & {
  readonly error?: string;
  readonly helperText?: string;
  readonly inputStyle?: StyleProp<TextStyle>;
  readonly label?: string;
  readonly labelStyle?: StyleProp<TextStyle>;
  readonly rightElement?: ReactNode;
  readonly size?: ControlSize;
  readonly style?: StyleProp<ViewStyle>;
};

export function Field({
  error,
  helperText,
  inputStyle,
  label,
  labelStyle,
  placeholderTextColor = color.textSubtle,
  rightElement,
  selectTextOnFocus,
  size = "regular",
  onFocus,
  onBlur,
  onChangeText,
  returnKeyType,
  style,
  ...inputProps
}: FieldProps) {
  const supportingText = error ?? helperText;
  const input = useRef<TextInputInstance>(null);
  const selectionHandled = useRef(false);

  return (
    <View style={[styles.root, style]}>
      {label === undefined ? null : (
        <Text style={[styles.label, labelStyle]}>{label}</Text>
      )}
      <View
        style={[
          styles.inputShell,
          size === "compact" ? styles.inputShellCompact : null,
          error === undefined ? null : styles.inputShellError,
        ]}
      >
        <TextInput
          {...inputProps}
          ref={input}
          onFocus={(event) => {
            if (selectTextOnFocus && !selectionHandled.current) {
              selectionHandled.current = true;
              input.current?.setSelection(
                0,
                (inputProps.value ?? inputProps.defaultValue ?? "").length
              );
            }
            onFocus?.(event);
          }}
          onBlur={(event) => {
            selectionHandled.current = false;
            onBlur?.(event);
          }}
          onChangeText={(value) => {
            selectionHandled.current = true;
            onChangeText?.(value);
          }}
          placeholderTextColor={placeholderTextColor}
          returnKeyType={
            inputProps.keyboardType === "decimal-pad" ||
            inputProps.keyboardType === "number-pad" ||
            inputProps.keyboardType === "numeric"
              ? undefined
              : returnKeyType
          }
          selectionColor={color.primary}
          style={[
            styles.input,
            size === "compact" ? styles.inputCompact : null,
            inputProps.multiline === true ? styles.inputMultiline : null,
            inputStyle,
          ]}
        />
        {rightElement === undefined ? null : (
          <View style={styles.rightElement}>{rightElement}</View>
        )}
      </View>
      {supportingText === undefined ? null : (
        <Text
          style={[
            styles.supportingText,
            error === undefined ? null : styles.errorText,
          ]}
        >
          {supportingText}
        </Text>
      )}
    </View>
  );
}

export function NumberField(props: FieldProps) {
  return <Field keyboardType="decimal-pad" inputMode="decimal" {...props} />;
}

export function TextArea(props: FieldProps) {
  return <Field multiline textAlignVertical="top" {...props} />;
}

export function SearchField(props: FieldProps) {
  return (
    <Field
      autoCapitalize="none"
      autoCorrect={false}
      inputMode="search"
      returnKeyType="search"
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  label: {
    ...textStyle.small,
  },
  inputShell: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: control.borderWidth,
    borderColor: color.controlBorder,
    borderRadius: control.radius,
    backgroundColor: color.surface,
  },
  inputShellCompact: {
    minHeight: layout.compactControlHeight,
  },
  inputShellError: {
    borderColor: color.dangerBorder,
  },
  input: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  inputCompact: {
    paddingHorizontal: spacing.md,
    paddingVertical: 0,
  },
  inputMultiline: {
    minHeight: layout.controlHeight * 2,
  },
  rightElement: {
    flexShrink: 0,
    paddingRight: spacing.md,
  },
  supportingText: {
    ...textStyle.caption,
  },
  errorText: {
    color: color.dangerText,
  },
});
