import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { useMachine, useSharedMachine } from "@/hooks/use-machine";
import { connectionLabel } from "@/lib/account-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import {
  AccountEvents,
  AccountMachine,
  AccountStates,
} from "@/machines/account-machine";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { Option } from "effect";
import { router } from "expo-router";
import { LogOut } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

export default function ServerScreen() {
  const [snapshot, send] = useMachine(() => MachineAtoms.make(AccountMachine));
  const [session, sendSession] = useSharedMachine(SessionMachineAtom);
  const open = AccountStates.get(snapshot, "Open");
  const ready = AccountStates.get(snapshot, "Open.Ready");
  const failed = AccountStates.get(snapshot, "Open.Failed");
  const signOut = (
    <Button
      icon={LogOut}
      loading={SessionStates.matches(session, "SignedIn.SigningOut")}
      onPress={() => sendSession(SessionEvents.SignOut())}
      variant="danger"
    >
      Sign out of this phone
    </Button>
  );

  return (
    <Page
      back={{
        label: "Account",
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }
          router.replace("/settings/account");
        },
      }}
      title="Server & sign-in"
    >
      {Option.isSome(failed) ? (
        <RetryNotice
          message={failed.value.message}
          onRetry={() => send(AccountEvents.Retry())}
          title="Server unavailable"
        />
      ) : Option.isNone(ready) ? (
        <LoadingView message="Loading account" />
      ) : (
        <View>
          {[
            { label: "Server", value: ready.value.serverUrl },
            {
              label: "Connection",
              value:
                connectionLabel[
                  Option.match(open, {
                    onNone: () => "Connecting" as const,
                    onSome: (value) => value.connection,
                  })
                ],
            },
            {
              label: "Signed in as",
              value: `Owner, on ${ready.value.profile.caller.name}`,
            },
            {
              label: "Time zone",
              value: ready.value.profile.timeZone ?? "Not reported yet",
            },
          ].map((row, index) => (
            <View
              key={row.label}
              style={[styles.row, index > 0 ? styles.divider : null]}
            >
              <Text style={styles.label}>{row.label}</Text>
              <Text selectable style={styles.value}>
                {row.value}
              </Text>
            </View>
          ))}
        </View>
      )}
      {signOut}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: layout.rowHeight,
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  label: {
    ...textStyle.caption,
  },
  value: {
    ...textStyle.body,
  },
});
