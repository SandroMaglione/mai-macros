import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { AttributeEditor } from "@/machines/events-machine";
import type {
  AttributeForm,
  AttributeTextField,
  EntryAttributeDraft,
} from "@/machines/tracker-attribute-drafts";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import {
  numberRangeText,
  type TrackerAttribute,
} from "@mai/event-tracking/attributes";
import { Array } from "effect";
import { Plus, X } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

function Pill({
  accessibilityLabel,
  active,
  disabled,
  label,
  onPress,
  removable = false,
}: {
  readonly accessibilityLabel: string;
  readonly active: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onPress: () => void;
  readonly removable?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        active ? styles.pillActive : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[styles.pillText, active ? styles.pillTextActive : null]}
      >
        {label}
      </Text>
      {removable ? <X color={color.textSubtle} size={15} /> : null}
    </Pressable>
  );
}

export function EntryAttributeInput({
  attribute,
  disabled,
  draft,
  onChange,
}: {
  readonly attribute: TrackerAttribute;
  readonly disabled: boolean;
  readonly draft: EntryAttributeDraft | undefined;
  readonly onChange: (change: EntryAttributeDraft) => void;
}) {
  if (attribute.kind === "number") {
    return (
      <Field
        editable={!disabled}
        keyboardType="numbers-and-punctuation"
        label={
          attribute.unit === undefined
            ? attribute.name
            : `${attribute.name} (${attribute.unit})`
        }
        onChangeText={(text) => {
          onChange({ attributeId: attribute.id, kind: "number", text });
        }}
        placeholder={
          attribute.minimum !== undefined && attribute.maximum !== undefined
            ? `${attribute.minimum}–${attribute.maximum}`
            : numberRangeText({ ...attribute, unit: undefined })
        }
        value={draft?.kind === "number" ? draft.text : ""}
      />
    );
  }

  if (attribute.kind === "yes-no") {
    return (
      <View style={styles.yesNo}>
        <Text style={styles.yesNoName}>{attribute.name}</Text>
        {[true, false].map((value) => (
          <Pill
            accessibilityLabel={`${attribute.name}, ${value ? "yes" : "no"}`}
            active={draft?.kind === "yes-no" && draft.value === value}
            disabled={disabled}
            key={value ? "yes" : "no"}
            label={value ? "Yes" : "No"}
            onPress={() => {
              onChange({ attributeId: attribute.id, kind: "yes-no", value });
            }}
          />
        ))}
      </View>
    );
  }

  const chosen = draft?.kind === "choice" ? draft.optionId : null;

  return (
    <View style={styles.choice}>
      <Text style={styles.choiceName}>{attribute.name}</Text>
      <View style={styles.pills}>
        {attribute.options
          .filter((option) => option.archived !== true || option.id === chosen)
          .map((option) => (
            <Pill
              accessibilityLabel={`${attribute.name}, ${option.name}`}
              active={option.id === chosen}
              disabled={disabled}
              key={option.id}
              label={option.name}
              onPress={() => {
                onChange({
                  attributeId: attribute.id,
                  kind: "choice",
                  optionId: option.id,
                });
              }}
            />
          ))}
      </View>
    </View>
  );
}

export function AttributeEditorForm({
  disabled,
  editor,
  onAddOption,
  onChangeKind,
  onChangeText,
  onRemoveOption,
}: {
  readonly disabled: boolean;
  readonly editor: AttributeEditor;
  readonly onAddOption: () => void;
  readonly onChangeKind: (value: AttributeForm["kind"]) => void;
  readonly onChangeText: (change: {
    readonly field: typeof AttributeTextField.Type;
    readonly value: string;
  }) => void;
  readonly onRemoveOption: (index: number) => void;
}) {
  const { form, issue } = editor;

  return (
    <View style={styles.form}>
      {issue === null ? null : <Notice message={issue} tone="danger" />}
      <Field
        autoCapitalize="sentences"
        editable={!disabled}
        label="Name"
        maxLength={40}
        onChangeText={(value) => {
          onChangeText({ field: "name", value });
        }}
        placeholder="Place"
        value={form.name}
      />
      {form.id === null ? (
        <SegmentedControl
          accessibilityRole="radiogroup"
          disabled={disabled}
          onSelect={onChangeKind}
          options={[
            { label: "Choice", value: "choice" },
            { label: "Yes or no", value: "yes-no" },
            { label: "Number", value: "number" },
          ]}
          selected={form.kind}
        />
      ) : null}

      {form.kind === "choice" ? (
        <View style={styles.choice}>
          {Array.isReadonlyArrayNonEmpty(form.options) ? (
            <View style={styles.pills}>
              {form.options.map((option, index) => (
                <Pill
                  accessibilityLabel={`Remove ${option.name}`}
                  active={false}
                  disabled={disabled}
                  key={option.id ?? option.name}
                  label={option.name}
                  onPress={() => {
                    onRemoveOption(index);
                  }}
                  removable
                />
              ))}
            </View>
          ) : null}
          <View style={styles.addOption}>
            <Field
              accessibilityLabel="New option"
              autoCapitalize="sentences"
              editable={!disabled}
              maxLength={40}
              onChangeText={(value) => {
                onChangeText({ field: "optionInput", value });
              }}
              onSubmitEditing={onAddOption}
              placeholder="Add an option"
              returnKeyType="done"
              style={styles.fill}
              submitBehavior="submit"
              value={form.optionInput}
            />
            <Button
              accessibilityLabel="Add option"
              disabled={disabled || form.optionInput.trim() === ""}
              icon={Plus}
              onPress={onAddOption}
              variant="secondary"
            >
              Add
            </Button>
          </View>
        </View>
      ) : null}

      {form.kind === "number" ? (
        <View style={styles.addOption}>
          <Field
            editable={!disabled}
            keyboardType="numbers-and-punctuation"
            label="Lowest"
            onChangeText={(value) => {
              onChangeText({ field: "minimum", value });
            }}
            style={styles.fill}
            value={form.minimum}
          />
          <Field
            editable={!disabled}
            keyboardType="numbers-and-punctuation"
            label="Highest"
            onChangeText={(value) => {
              onChangeText({ field: "maximum", value });
            }}
            style={styles.fill}
            value={form.maximum}
          />
          <Field
            autoCapitalize="none"
            autoCorrect={false}
            editable={!disabled}
            label="Unit"
            maxLength={16}
            onChangeText={(value) => {
              onChangeText({ field: "unit", value });
            }}
            style={styles.fill}
            value={form.unit}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.72,
  },
  fill: {
    minWidth: 0,
    flex: 1,
  },
  form: {
    gap: spacing.lg,
    paddingBottom: spacing.sm,
  },
  choice: {
    gap: spacing.sm,
  },
  choiceName: {
    ...textStyle.small,
  },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  pill: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    backgroundColor: color.surfaceRaised,
  },
  pillActive: {
    backgroundColor: color.primary,
  },
  pillText: {
    ...textStyle.body,
    flexShrink: 1,
  },
  pillTextActive: {
    color: color.primaryForeground,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  yesNo: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  yesNoName: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  addOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
});
