import { Button } from "@/components/ui/button";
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
} from "@/machines/backup-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import { Option } from "effect";
import { router } from "expo-router";
import { Download, Smartphone, Upload, X } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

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

const styles = StyleSheet.create({
  sectionBody: {
    gap: spacing.md,
  },
  helperText: {
    ...textStyle.small,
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
