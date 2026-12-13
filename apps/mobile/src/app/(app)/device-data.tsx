import { DataReplacementSummary } from "@/components/data-replacement";
import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { SectionCard } from "@/components/ui/section-card";
import { useMachine, useSharedMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { MachineAtoms } from "@/lib/machine-runtime";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import {
  DeviceDataUploadEvents,
  DeviceDataUploadMachine,
  DeviceDataUploadStates,
} from "@/machines/device-data-upload-machine";
import { SessionEvents } from "@/machines/session-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import { Option, Schema } from "effect";
import { router } from "expo-router";
import {
  Check,
  ChevronLeft,
  CloudUpload,
  RefreshCw,
} from "lucide-react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";

const DeviceDataParams = Schema.Struct({
  confirm: Schema.optionalKey(Schema.Literal("1")),
});

export default function DeviceDataScreen() {
  const params = useSchemaLocalSearchParams(DeviceDataParams);
  const autoConfirm =
    __DEV__ && Option.exists(params, (value) => value.confirm === "1");
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top", "bottom"]}
      >
        <AppHeader
          embedded
          eyebrow="This phone"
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
          title="Upload data"
        />
        <DeviceDataUpload autoConfirm={autoConfirm} />
      </AppScreen>
    </View>
  );
}

function DeviceDataUpload({ autoConfirm }: { readonly autoConfirm: boolean }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(DeviceDataUploadMachine, { autoConfirm })
  );
  const ready = DeviceDataUploadStates.get(snapshot, "Ready");
  const confirming = DeviceDataUploadStates.get(snapshot, "Ready.Confirming");
  const uploading = DeviceDataUploadStates.get(snapshot, "Ready.Uploading");
  const countsFailed = DeviceDataUploadStates.get(
    snapshot,
    "Ready.ServerCountsFailed"
  );
  const checkFailed = DeviceDataUploadStates.get(snapshot, "CheckFailed");
  const uploaded = DeviceDataUploadStates.matches(snapshot, "Ready.Uploaded");
  const serverCounts = Option.orElse(
    Option.map(confirming, (state) => state.serverCounts),
    () => Option.map(uploading, (state) => state.serverCounts)
  );

  if (
    DeviceDataUploadStates.matches(snapshot, "Checking") ||
    DeviceDataUploadStates.matches(snapshot, "Ready.LoadingServerCounts")
  ) {
    return <LoadingView message="Reading this phone's data" />;
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      {DeviceDataUploadStates.matches(snapshot, "NoDeviceData") ? (
        <Notice
          message="This phone has no Mai data from before it used the server."
          tone="neutral"
        />
      ) : null}

      {Option.isSome(checkFailed) ? (
        <RetryNotice
          message={checkFailed.value.message}
          onRetry={() => send(DeviceDataUploadEvents.Retry())}
        />
      ) : null}

      {Option.isSome(countsFailed) ? (
        <RetryNotice
          message={countsFailed.value.message}
          onRetry={() => send(DeviceDataUploadEvents.Retry())}
        />
      ) : null}

      {Option.isSome(ready) && Option.isSome(serverCounts) ? (
        <SectionCard style={styles.card}>
          <Text style={styles.intro}>
            This phone still has the data you recorded before Mai used a server.
            Uploading copies it to the server. The data stays on this phone too.
          </Text>
          <DataReplacementSummary
            incoming={ready.value.deviceCounts}
            incomingLabel="This phone"
            server={serverCounts.value}
          />
          {Option.isSome(confirming) && confirming.value.message !== null ? (
            <Notice
              message={confirming.value.message}
              title="Upload failed"
              tone="danger"
            />
          ) : null}
          <Button
            disabled={Option.isNone(confirming)}
            icon={CloudUpload}
            loading={Option.isSome(uploading)}
            onPress={() => send(DeviceDataUploadEvents.Confirm())}
            variant="danger"
          >
            Replace the server&apos;s data
          </Button>
        </SectionCard>
      ) : null}

      {uploaded ? <UploadedNotice /> : null}

      <LoadingOverlay
        message="Uploading this phone's data"
        visible={Option.isSome(uploading)}
      />
    </ScrollView>
  );
}

function RetryNotice({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.retry}>
      <Notice message={message} title="Could not continue" tone="danger" />
      <Button icon={RefreshCw} onPress={onRetry} variant="secondary">
        Try again
      </Button>
    </View>
  );
}

function UploadedNotice() {
  const [, send] = useSharedMachine(SessionMachineAtom);
  return (
    <View style={styles.retry}>
      <Notice
        message="The server now has this phone's data."
        title="Uploaded"
        tone="success"
      />
      <Button
        icon={Check}
        onPress={() => {
          send(SessionEvents.DismissDeviceDataOffer());
          router.back();
        }}
      >
        Done
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    flex: 1,
  },
  body: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  intro: {
    color: color.textMuted,
    fontSize: tokens.type.size.md,
    lineHeight: tokens.type.lineHeight.md,
  },
  retry: {
    gap: spacing.md,
  },
});
