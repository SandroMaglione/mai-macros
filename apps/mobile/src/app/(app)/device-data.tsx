import { DataReplacementSummary } from "@/components/data-replacement";
import { Button } from "@/components/ui/button";
import { IconTile } from "@/components/ui/icon-tile";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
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
import { spacing, textStyle } from "@/theme/tokens";
import { Option, Schema } from "effect";
import { router } from "expo-router";
import { Check, CloudUpload, Smartphone } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

const DeviceDataParams = Schema.Struct({
  confirm: Schema.optionalKey(Schema.Literal("1")),
});

export default function DeviceDataScreen() {
  const params = useSchemaLocalSearchParams(DeviceDataParams);
  const autoConfirm =
    __DEV__ && Option.exists(params, (value) => value.confirm === "1");
  return (
    <Page
      back={{
        label: "Back",
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }
          router.replace("/backup");
        },
      }}
      title="This phone's data"
    >
      <DeviceDataUpload autoConfirm={autoConfirm} />
    </Page>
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
    <>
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
          title="Could not continue"
        />
      ) : null}

      {Option.isSome(countsFailed) ? (
        <RetryNotice
          message={countsFailed.value.message}
          onRetry={() => send(DeviceDataUploadEvents.Retry())}
          title="Could not continue"
        />
      ) : null}

      {Option.isSome(ready) && Option.isSome(serverCounts) ? (
        <View style={styles.card}>
          <View style={styles.lead}>
            <IconTile icon={Smartphone} tone="cool" />
            <Text style={styles.intro}>
              This phone still has the data you recorded before Mai used a
              server. Uploading copies it to the server. It stays on this phone
              too.
            </Text>
          </View>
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
        </View>
      ) : null}

      {uploaded ? <UploadedNotice /> : null}

      <LoadingOverlay
        message="Uploading this phone's data"
        visible={Option.isSome(uploading)}
      />
    </>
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
  card: {
    gap: spacing.xl,
  },
  lead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  intro: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  retry: {
    gap: spacing.md,
  },
});
