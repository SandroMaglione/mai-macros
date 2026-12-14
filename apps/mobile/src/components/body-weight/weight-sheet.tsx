import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Notice } from "@/components/ui/notice";
import { Sheet } from "@/components/ui/sheet";
import { TextAction } from "@/components/ui/text-action";
import { fullDateLabel } from "@/lib/date-labels";
import { textStyle } from "@/theme/tokens";
import { Ellipsis } from "lucide-react-native";
import {
  ActionSheetIOS,
  Alert,
  Platform,
  StyleSheet,
  Text,
} from "react-native";

export function WeightSheet({
  dateKey,
  deleting,
  hasEntry,
  message,
  onCancel,
  onChange,
  onDelete,
  onSave,
  placeholder,
  saving,
  value,
  visible,
}: {
  readonly dateKey: string;
  readonly deleting: boolean;
  readonly hasEntry: boolean;
  readonly message: string | null;
  readonly onCancel: () => void;
  readonly onChange: (value: string) => void;
  readonly onDelete: () => void;
  readonly onSave: () => void;
  readonly placeholder?: string;
  readonly saving: boolean;
  readonly value: string;
  readonly visible: boolean;
}) {
  const busy = saving || deleting;
  const dateLabel = fullDateLabel({ dateKey });
  const confirmDelete = () => {
    Alert.alert("Delete weight?", `Remove the reading for ${dateLabel}.`, [
      { style: "cancel", text: "Cancel" },
      { onPress: onDelete, style: "destructive", text: "Delete weight" },
    ]);
  };

  return (
    <Sheet
      dismissLabel="Cancel"
      leading={<TextAction disabled={busy} label="Cancel" onPress={onCancel} />}
      onDismiss={busy ? null : onCancel}
      subtitle={dateLabel}
      title={hasEntry ? "Edit weight" : "Add weight"}
      trailing={
        hasEntry ? (
          <IconButton
            accessibilityLabel="More weight actions"
            disabled={busy}
            icon={Ellipsis}
            loading={deleting}
            onPress={() => {
              if (Platform.OS !== "ios") {
                confirmDelete();
                return;
              }

              ActionSheetIOS.showActionSheetWithOptions(
                {
                  cancelButtonIndex: 1,
                  destructiveButtonIndex: 0,
                  options: ["Delete weight", "Cancel"],
                  userInterfaceStyle: "dark",
                },
                (buttonIndex) => {
                  if (buttonIndex === 0) confirmDelete();
                }
              );
            }}
            variant="ghost"
          />
        ) : undefined
      }
      visible={visible}
    >
      <Field
        accessibilityLabel="Body weight in kilograms"
        autoFocus
        editable={!busy}
        inputMode="decimal"
        inputStyle={styles.input}
        keyboardType="decimal-pad"
        label="Body weight"
        onChangeText={onChange}
        onSubmitEditing={onSave}
        placeholder={placeholder ?? "0,0"}
        returnKeyType="done"
        rightElement={<Text style={styles.unit}>kg</Text>}
        selectTextOnFocus
        value={value}
      />
      {message === null ? null : <Notice message={message} tone="danger" />}
      <Button
        disabled={busy || value.trim() === ""}
        loading={saving}
        onPress={onSave}
      >
        {hasEntry ? "Save changes" : "Save weight"}
      </Button>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
  unit: {
    ...textStyle.body,
    color: textStyle.small.color,
  },
});
