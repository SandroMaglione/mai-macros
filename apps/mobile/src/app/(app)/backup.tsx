import { Button } from "@/components/ui/button";
import { DisclosureCard } from "@/components/ui/disclosure-card";
import { Field } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingOverlay } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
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
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { FoodCatalogTransfer } from "@mai/nutrition";
import { HashSet, Option } from "effect";
import { router } from "expo-router";
import {
  BookCopy,
  Download,
  Square,
  SquareCheckBig,
  Smartphone,
  Upload,
  X,
} from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

export default function BackupScreen() {
  return (
    <Page
      back={{
        label: "Settings",
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }
          router.replace("/settings");
        },
      }}
      subtitle="Everything here works on the data stored on the server."
      title="Data & backup"
    >
      <ExportBackupSection />
      <ImportBackupSection />
      <Group lined title="This phone">
        <ListRow
          accessibilityHint="Opens the upload of data recorded on this phone before it used the server"
          detail="Data recorded before this phone used the server"
          divider={false}
          leading={<IconTile icon={Smartphone} tone="cool" />}
          onPress={() => {
            router.push("/device-data");
          }}
          title="Upload this phone's data"
        />
      </Group>
      <DisclosureCard
        detail="Share foods with another Mai"
        icon={BookCopy}
        title="Food catalog"
        tone="violet"
      >
        <CatalogExportSection />
        <CatalogImportSection />
      </DisclosureCard>
    </Page>
  );
}

function ExportBackupSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(BackupExportMachine)
  );
  const exporting = snapshot.state.path === "Exporting";
  return (
    <>
      <Group
        description="Downloads all of the server's data to a backup file."
        title="Back up"
      >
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
      </Group>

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
      <Group lined title="Restore">
        <View style={styles.sectionBody}>
          <Text style={styles.warningText}>
            Replaces all of the server&apos;s data with a backup file.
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
      </Group>

      <LoadingOverlay
        message={
          isImporting ? "Replacing the server's data" : "Opening backup file"
        }
        visible={isPicking || isImporting}
      />
    </>
  );
}

function CatalogExportSection() {
  const [snapshot, send] = useMachine(() =>
    BackupMachineAtoms.make(CatalogExportMachine)
  );
  const isExporting = snapshot.state.path === "ExportingCatalog";
  return (
    <>
      <View style={styles.sectionBody}>
        <Button
          disabled={isExporting}
          icon={Download}
          loading={isExporting}
          onPress={() => send(CatalogExportEvents.ExportCatalog())}
          variant="secondary"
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
      <View style={styles.sectionBody}>
        <Button
          disabled={isBusy}
          icon={Upload}
          loading={isPreviewing}
          onPress={() =>
            send(CatalogImportEvents.OpenPreviewCatalogImportFile())
          }
          variant="secondary"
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

      {Option.isSome(preview) && (
        <Group title="Preview">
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
        </Group>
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
        color={selected ? color.accent : color.textSubtle}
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
  sectionBody: {
    gap: spacing.md,
  },
  helperText: {
    ...textStyle.small,
  },
  catalogMetricRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  catalogMetricText: {
    ...textStyle.small,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  catalogCandidateList: {
    gap: spacing.sm,
  },
  catalogCandidate: {
    minHeight: layout.itemRowHeight,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    borderRadius: radius.chip,
    padding: spacing.md,
    backgroundColor: color.bg,
  },
  catalogCandidateSelected: {
    backgroundColor: color.accentSoft,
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
    ...textStyle.bodyStrong,
  },
  catalogCandidateBrand: {
    ...textStyle.caption,
  },
  catalogBadgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  catalogBadge: {
    justifyContent: "center",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  catalogBadgeText: {
    ...textStyle.micro,
  },
  inlineActions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  inlineAction: {
    flex: 1,
  },
  warningText: {
    ...textStyle.small,
    color: color.dangerText,
  },
  pressed: {
    opacity: 0.86,
  },
});

const catalogBadgeToneStyles = StyleSheet.create({
  danger: {
    backgroundColor: color.dangerBg,
  },
  neutral: {
    backgroundColor: color.surface,
  },
  success: {
    backgroundColor: color.okSoft,
  },
  warning: {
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
