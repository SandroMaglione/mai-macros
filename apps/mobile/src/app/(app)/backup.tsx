import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingOverlay } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { SectionCard } from "@/components/ui/section-card";
import { DataReplacementSummary } from "@/components/data-replacement";
import { useMachine } from "@/hooks/use-machine";
import { BackupMachineAtoms } from "@/lib/backup-runtime-client";
import {
  BackupExportEvents,
  BackupExportMachine,
  BackupImportEvents,
  BackupImportMachine,
  BackupImportStates,
  CatalogExportEvents,
  CatalogExportMachine,
  CatalogImportEvents,
  CatalogImportMachine,
  CatalogImportStates,
} from "@/machines/backup-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import { FoodCatalogTransfer } from "@mai/nutrition";
import { HashSet, Option } from "effect";
import { router } from "expo-router";
import {
  ChevronLeft,
  Download,
  Square,
  SquareCheckBig,
  Smartphone,
  Upload,
  X,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

export default function BackupScreen() {
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top", "bottom"]}
      >
        <AppHeader
          embedded
          eyebrow="Server data"
          leading={
            <IconButton
              accessibilityLabel="Back"
              icon={ChevronLeft}
              onPress={() => {
                router.back();
              }}
              variant="ghost"
            />
          }
          shadow
          title="Data & backup"
        />

        <KeyboardAwareScrollView
          alwaysBounceVertical={false}
          bottomOffset={spacing.lg}
          contentContainerStyle={styles.settingsScrollContent}
          keyboardShouldPersistTaps="handled"
          style={styles.settingsScroll}
        >
          <ExportBackupSection />
          <ImportBackupSection />
          <PhoneDataSection />
          <CatalogExportSection />
          <CatalogImportSection />
        </KeyboardAwareScrollView>
      </AppScreen>
    </View>
  );
}

function ExportBackupSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(BackupExportMachine)
  );
  const exporting = snapshot.state.path === "Exporting";
  return (
    <>
      <BackupSettingsSection divider={false} title="Export">
        <View style={styles.sectionBody}>
          <Field
            autoCapitalize="words"
            autoCorrect={false}
            editable={!exporting}
            label="Name"
            placeholder="Mai backup"
            value={snapshot.value.backupName}
            onChangeText={(value) =>
              send(BackupExportEvents.ChangeBackupName({ backupName: value }))
            }
          />
          <Text style={styles.helperText}>
            Downloads all of the server&apos;s data to a backup file.
          </Text>
          <Button
            disabled={exporting}
            icon={Download}
            loading={exporting}
            onPress={() => send(BackupExportEvents.ExportBackup())}
          >
            Export backup
          </Button>

          {snapshot.state.path === "Success" && (
            <Notice message={snapshot.state.value.message} tone="success" />
          )}

          {snapshot.state.path === "Failed" && (
            <Notice
              message={snapshot.state.value.message}
              title="Export failed"
              tone="danger"
            />
          )}
        </View>
      </BackupSettingsSection>

      <LoadingOverlay
        message="Downloading the server's data"
        visible={exporting}
      />
    </>
  );
}

function ImportBackupSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(BackupImportMachine)
  );
  const isPicking = snapshot.state.path === "PickingFile";
  const selected = BackupImportStates.get(snapshot, "Selected");
  const isLoadingCounts = BackupImportStates.matches(
    snapshot,
    "Selected.LoadingServerCounts"
  );
  const confirming = BackupImportStates.get(snapshot, "Selected.Confirming");
  const importing = BackupImportStates.get(snapshot, "Selected.Importing");
  const serverCounts = Option.orElse(
    Option.map(confirming, (state) => state.serverCounts),
    () => Option.map(importing, (state) => state.serverCounts)
  );
  const isImporting = Option.isSome(importing);
  return (
    <>
      <BackupSettingsSection divider title="Import">
        <View style={styles.sectionBody}>
          <Text style={styles.warningText}>
            Import replaces all of the server&apos;s data with a backup file.
          </Text>
          {Option.isNone(selected) ? (
            <Button
              disabled={isPicking}
              icon={Upload}
              loading={isPicking}
              onPress={() => send(BackupImportEvents.ImportFile())}
              variant="danger"
            >
              Choose backup file
            </Button>
          ) : null}

          {Option.isSome(selected) ? (
            <Text style={styles.helperText}>{selected.value.fileName}</Text>
          ) : null}

          {Option.isSome(selected) && Option.isSome(serverCounts) ? (
            <DataReplacementSummary
              incoming={selected.value.fileCounts}
              incomingLabel="Backup file"
              server={serverCounts.value}
            />
          ) : null}

          {Option.isSome(confirming) && confirming.value.message !== null ? (
            <Notice
              message={confirming.value.message}
              title="Import failed"
              tone="danger"
            />
          ) : null}

          {Option.isSome(selected) ? (
            <View style={styles.inlineActions}>
              <Button
                disabled={isImporting}
                icon={X}
                onPress={() => send(BackupImportEvents.Cancel())}
                style={styles.inlineAction}
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                disabled={Option.isNone(confirming)}
                icon={Upload}
                loading={isImporting || isLoadingCounts}
                onPress={() => send(BackupImportEvents.Confirm())}
                style={styles.inlineAction}
                variant="danger"
              >
                Replace data
              </Button>
            </View>
          ) : null}

          {snapshot.state.path === "Success" && (
            <Notice message={snapshot.state.value.message} tone="success" />
          )}

          {snapshot.state.path === "Failed" && (
            <Notice
              message={snapshot.state.value.message}
              title="Import failed"
              tone="danger"
            />
          )}
        </View>
      </BackupSettingsSection>

      <LoadingOverlay
        message={
          isImporting ? "Replacing the server's data" : "Opening backup file"
        }
        visible={isPicking || isImporting}
      />
    </>
  );
}

function PhoneDataSection() {
  return (
    <BackupSettingsSection divider title="This phone">
      <View style={styles.sectionBody}>
        <Text style={styles.helperText}>
          Data recorded on this phone before it used the server stays on the
          phone until you upload it.
        </Text>
        <Button
          icon={Smartphone}
          onPress={() => {
            router.push("/device-data");
          }}
          variant="secondary"
        >
          Upload this phone&apos;s data
        </Button>
      </View>
    </BackupSettingsSection>
  );
}

function CatalogExportSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(CatalogExportMachine)
  );
  const isExporting = snapshot.state.path === "ExportingCatalog";
  return (
    <>
      <BackupSettingsSection divider title="Export catalog">
        <View style={styles.sectionBody}>
          <Button
            disabled={isExporting}
            icon={Download}
            loading={isExporting}
            onPress={() => send(CatalogExportEvents.ExportCatalog())}
          >
            Export catalog file
          </Button>

          {snapshot.state.path === "Success" && (
            <Notice message={snapshot.state.value.message} tone="success" />
          )}

          {snapshot.state.path === "Failed" && (
            <Notice
              message={snapshot.state.value.message}
              title="Export catalog failed"
              tone="danger"
            />
          )}
        </View>
      </BackupSettingsSection>

      <LoadingOverlay message="Exporting catalog" visible={isExporting} />
    </>
  );
}

function CatalogImportSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(CatalogImportMachine)
  );
  const isImporting = CatalogImportStates.matches(
    snapshot,
    "CatalogPreview.ImportingCatalog"
  );
  const isPreviewing = snapshot.state.path === "ImportingPreview";
  const isPreviewReady =
    CatalogImportStates.matches(snapshot, "CatalogPreview.SelectFoods") ||
    isImporting;
  const isBusy = isImporting || isPreviewing;
  const preview = Option.filter(
    CatalogImportStates.get(snapshot, "CatalogPreview"),
    () => isPreviewReady
  );
  const importSuccess = CatalogImportStates.get(
    snapshot,
    "CatalogPreview.Success"
  );
  const importFailure = CatalogImportStates.get(
    snapshot,
    "CatalogPreview.Failed"
  );
  return (
    <>
      <BackupSettingsSection divider title="Import catalog">
        <View style={styles.sectionBody}>
          <Button
            disabled={isBusy}
            icon={Upload}
            loading={isPreviewing}
            onPress={() =>
              send(CatalogImportEvents.OpenPreviewCatalogImportFile())
            }
          >
            Choose catalog file
          </Button>

          {Option.isSome(importSuccess) && (
            <Notice message={importSuccess.value.message} tone="success" />
          )}

          {Option.isSome(importFailure) && (
            <Notice
              message={importFailure.value.message}
              title="Import catalog failed"
              tone="danger"
            />
          )}
        </View>
      </BackupSettingsSection>

      {Option.isSome(preview) && (
        <BackupSettingsSection divider title="Preview">
          <View style={styles.sectionBody}>
            <View style={styles.catalogMetricRow}>
              <Text style={styles.catalogMetricText}>
                {preview.value.previewCandidates.length} candidates
              </Text>
              <Text style={styles.catalogMetricText}>
                {HashSet.size(preview.value.selectedFoodIds)} selected
              </Text>
            </View>

            <View style={styles.catalogCandidateList}>
              {preview.value.previewCandidates.map(
                (candidate: FoodCatalogTransfer.FoodCatalogImportCandidate) => (
                  <CatalogCandidateRow
                    key={candidate.food.id}
                    candidate={candidate}
                    disabled={isBusy}
                    selected={HashSet.has(
                      preview.value.selectedFoodIds,
                      candidate.food.id
                    )}
                    onToggle={() =>
                      send(
                        CatalogImportEvents.ToggleCatalogFood({
                          foodId: candidate.food.id,
                        })
                      )
                    }
                  />
                )
              )}
            </View>

            <Button
              icon={Upload}
              loading={isImporting}
              onPress={() =>
                send(CatalogImportEvents.ImportSelectedCatalogFoods())
              }
              disabled={
                HashSet.isEmpty(preview.value.selectedFoodIds) || isBusy
              }
            >
              Import selected
            </Button>
          </View>
        </BackupSettingsSection>
      )}

      <LoadingOverlay
        message={isImporting ? "Importing catalog" : "Opening catalog file"}
        visible={isBusy}
      />
    </>
  );
}

function CatalogCandidateRow({
  candidate,
  disabled,
  onToggle,
  selected,
}: {
  readonly candidate: FoodCatalogTransfer.FoodCatalogImportCandidate;
  readonly disabled: boolean;
  readonly onToggle: () => void;
  readonly selected: boolean;
}) {
  const selectable = candidate.selection.selectable;
  const isDisabled = disabled || !selectable;
  const CheckboxIcon = selected ? SquareCheckBig : Square;

  return (
    <Pressable
      accessibilityLabel={candidate.food.name}
      accessibilityRole="checkbox"
      accessibilityState={{
        checked: selected,
        disabled: isDisabled,
      }}
      disabled={isDisabled}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.catalogCandidate,
        selected ? styles.catalogCandidateSelected : null,
        isDisabled ? styles.catalogCandidateDisabled : null,
        pressed && !isDisabled ? styles.pressed : null,
      ]}
    >
      <CheckboxIcon
        color={selected ? color.primary : color.textSubtle}
        size={22}
        strokeWidth={2.8}
      />
      <View style={styles.catalogCandidateContent}>
        <Text numberOfLines={1} style={styles.catalogCandidateName}>
          {candidate.food.name}
        </Text>
        {candidate.food.brand === undefined ? null : (
          <Text numberOfLines={1} style={styles.catalogCandidateBrand}>
            {candidate.food.brand}
          </Text>
        )}
        <View style={styles.catalogBadgeRow}>
          <CatalogBadge
            label={CatalogCandidateStatusLabel[candidate.status]}
            tone={CatalogCandidateStatusTone[candidate.status]}
          />
          {candidate.nameStatus === "same-name-local" ? (
            <CatalogBadge
              label={
                candidate.sameNameLocalFoodIds.length === 1
                  ? "Name conflict"
                  : `${candidate.sameNameLocalFoodIds.length} name conflicts`
              }
              tone="warning"
            />
          ) : (
            <CatalogBadge label="Unique name" tone="neutral" />
          )}
        </View>
      </View>
    </Pressable>
  );
}

function CatalogBadge({
  label,
  tone,
}: {
  readonly label: string;
  readonly tone: "danger" | "neutral" | "success" | "warning";
}) {
  return (
    <View style={[styles.catalogBadge, catalogBadgeToneStyles[tone]]}>
      <Text style={[styles.catalogBadgeText, catalogBadgeTextStyles[tone]]}>
        {label}
      </Text>
    </View>
  );
}

function BackupSettingsSection({
  children,
  divider,
  title,
}: {
  readonly children: ReactNode;
  readonly divider: boolean;
  readonly title: string;
}) {
  return (
    <View
      style={[
        styles.settingsSection,
        divider ? null : styles.settingsSectionWithoutDivider,
      ]}
    >
      <Text style={styles.settingsSectionTitle}>{title}</Text>
      <SectionCard style={styles.card}>{children}</SectionCard>
    </View>
  );
}

const CatalogCandidateStatusLabel: Record<
  FoodCatalogTransfer.FoodCatalogImportCandidateStatus,
  string
> = {
  "already-present": "Already present",
  "id-conflict": "ID conflict",
  new: "New",
};

const CatalogCandidateStatusTone: Record<
  FoodCatalogTransfer.FoodCatalogImportCandidateStatus,
  "danger" | "neutral" | "success" | "warning"
> = {
  "already-present": "neutral",
  "id-conflict": "danger",
  new: "success",
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    flex: 1,
    gap: spacing.lg,
    paddingBottom: 0,
  },
  card: {
    backgroundColor: color.surface,
  },
  settingsScroll: {
    flex: 1,
  },
  settingsScrollContent: {
    gap: spacing.xxl,
    paddingBottom: spacing.xxl,
  },
  settingsSection: {
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: color.divider,
    paddingTop: spacing.xl,
  },
  settingsSectionWithoutDivider: {
    borderTopWidth: 0,
    paddingTop: 0,
  },
  settingsSectionTitle: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  sectionBody: {
    gap: spacing.md,
  },
  helperText: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.sm,
  },
  catalogMetricRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  catalogMetricText: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  catalogCandidateList: {
    gap: spacing.sm,
  },
  catalogCandidate: {
    minHeight: 86,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: color.divider,
    borderRadius: 6,
    padding: spacing.md,
    backgroundColor: color.field,
  },
  catalogCandidateSelected: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  catalogCandidateDisabled: {
    opacity: 0.62,
  },
  catalogCandidateContent: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  catalogCandidateName: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
  catalogCandidateBrand: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  catalogBadgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  catalogBadge: {
    minHeight: 24,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  catalogBadgeText: {
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
  },
  inlineActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  inlineAction: {
    flex: 1,
  },
  warningText: {
    color: color.dangerText,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  pressed: {
    opacity: 0.86,
  },
});

const catalogBadgeToneStyles = StyleSheet.create({
  danger: {
    borderColor: color.dangerBorder,
    backgroundColor: color.dangerBg,
  },
  neutral: {
    borderColor: color.divider,
    backgroundColor: color.statusNeutralSoft,
  },
  success: {
    borderColor: color.successBorder,
    backgroundColor: color.successBg,
  },
  warning: {
    borderColor: color.warningBorder,
    backgroundColor: color.warningBg,
  },
});

const catalogBadgeTextStyles = StyleSheet.create({
  danger: {
    color: color.dangerText,
  },
  neutral: {
    color: color.textMuted,
  },
  success: {
    color: color.successText,
  },
  warning: {
    color: color.warningText,
  },
});
