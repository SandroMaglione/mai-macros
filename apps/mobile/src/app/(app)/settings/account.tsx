import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { SectionCard } from "@/components/ui/section-card";
import { useMachine, useSharedMachine } from "@/hooks/use-machine";
import { MachineAtoms } from "@/lib/machine-runtime";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import {
  AccountEvents,
  AccountMachine,
  AccountStates,
} from "@/machines/account-machine";
import type { ApiScope, ConnectionStatus } from "@/machines/services/account";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import { Array, Option } from "effect";
import { router } from "expo-router";
import {
  Check,
  ChevronLeft,
  KeyRound,
  LogOut,
  RefreshCw,
  Trash2,
  Unplug,
  X,
} from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

const ConnectionLabel: Record<ConnectionStatus, string> = {
  Connecting: "Connecting…",
  Live: "Live: changes appear as they happen",
  Offline: "No connection",
  Paused: "Paused while Mai is in the background",
};

const Scopes: readonly { readonly scope: ApiScope; readonly label: string }[] =
  [
    { scope: "read", label: "Read" },
    { scope: "agent", label: "Agent" },
    { scope: "log", label: "Log" },
    { scope: "admin", label: "Admin" },
  ];

const _dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const ScopeDescription: Record<ApiScope, string> = {
  read: "Can read everything, change nothing.",
  agent:
    "Can read, add entries, weight, water, events and foods, and change or undo only what it added.",
  log: "Can read and record entries, weight, water, events and foods.",
  admin: "Can do everything, including plans, imports and tokens.",
};

export default function AccountScreen() {
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top", "bottom"]}
      >
        <AppHeader
          embedded
          eyebrow="Settings"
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
          title="Account"
        />
        <AccountContent />
      </AppScreen>
    </View>
  );
}

function AccountContent() {
  const [snapshot, send] = useMachine(() => MachineAtoms.make(AccountMachine));
  const open = AccountStates.get(snapshot, "Open");
  const ready = AccountStates.get(snapshot, "Open.Ready");
  const failed = AccountStates.get(snapshot, "Open.Failed");
  const created = AccountStates.get(snapshot, "Open.Ready.Created");
  const revoking = AccountStates.get(snapshot, "Open.Ready.Revoking");
  const confirming = AccountStates.get(
    snapshot,
    "Open.Ready.ConfirmingDisconnect"
  );
  const disconnecting = AccountStates.get(snapshot, "Open.Ready.Disconnecting");
  const pendingDisconnect = Option.orElse(
    Option.map(confirming, (state) => state.connectionId),
    () => Option.map(disconnecting, (state) => state.connectionId)
  );
  const creating = AccountStates.matches(snapshot, "Open.Ready.Creating");
  const idle = AccountStates.matches(snapshot, "Open.Ready.Idle");

  if (Option.isSome(failed)) {
    return (
      <View style={styles.body}>
        <Notice
          message={failed.value.message}
          title="Account unavailable"
          tone="danger"
        />
        <Button
          icon={RefreshCw}
          onPress={() => send(AccountEvents.Retry())}
          variant="secondary"
        >
          Try again
        </Button>
        <SignOutSection />
      </View>
    );
  }

  if (Option.isNone(ready)) {
    return <LoadingView message="Loading account" />;
  }

  const account = ready.value;
  return (
    <KeyboardAwareScrollView
      bottomOffset={spacing.lg}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.sectionTitle}>Server</Text>
      <SectionCard style={styles.card}>
        <Row label="Address" value={account.serverUrl} />
        <Row
          label="Signed in as"
          value={`Owner, on ${account.profile.caller.name}`}
        />
        <Row
          label="Connection"
          value={Option.match(open, {
            onNone: () => ConnectionLabel.Connecting,
            onSome: (value) => ConnectionLabel[value.connection],
          })}
        />
        <Row
          label="Time zone"
          value={account.profile.timeZone ?? "Not reported yet"}
        />
      </SectionCard>

      <SignOutSection />

      <Text style={styles.sectionTitle}>Connected apps</Text>
      <SectionCard style={styles.card}>
        <Text style={styles.helperText}>
          Apps you approved to use your data, such as Claude. Each keeps access
          until you disconnect it.
        </Text>
        {Array.isReadonlyArrayNonEmpty(account.apps) ? null : (
          <Notice
            message="No apps are connected. An app asks for your approval when it connects."
            tone="neutral"
          />
        )}
        {account.apps.map((app) => (
          <View key={app.id} style={styles.app}>
            <View style={styles.credential}>
              <View style={styles.credentialText}>
                <Text style={styles.credentialName}>{app.clientName}</Text>
                <Text style={styles.credentialMeta}>
                  {app.scope === "read" ? "Read only" : "Agent"}
                  {" · via "}
                  {app.redirectHost}
                </Text>
                <Text style={styles.credentialMeta}>
                  {`Connected ${_dateTime.format(new Date(app.createdAt))} · `}
                  {app.lastUsedAt === null
                    ? "not used yet"
                    : `last used ${_dateTime.format(new Date(app.lastUsedAt))}`}
                </Text>
              </View>
              {Option.contains(pendingDisconnect, app.id) ? null : (
                <IconButton
                  accessibilityLabel={`Disconnect ${app.clientName}`}
                  disabled={!idle}
                  icon={Unplug}
                  onPress={() =>
                    send(AccountEvents.AskDisconnect({ connectionId: app.id }))
                  }
                  variant="ghost"
                />
              )}
            </View>
            {Option.contains(pendingDisconnect, app.id) ? (
              <View style={styles.confirm}>
                <Notice
                  message={`${app.clientName} loses access at once: its next request is refused, and it must be approved again to come back. What it already wrote stays.`}
                  title={`Disconnect ${app.clientName}?`}
                  tone="warning"
                />
                <View style={styles.confirmActions}>
                  <Button
                    disabled={Option.isSome(disconnecting)}
                    icon={X}
                    onPress={() => send(AccountEvents.CancelDisconnect())}
                    style={styles.confirmAction}
                    variant="secondary"
                  >
                    Keep
                  </Button>
                  <Button
                    icon={Unplug}
                    loading={Option.isSome(disconnecting)}
                    onPress={() => send(AccountEvents.ConfirmDisconnect())}
                    style={styles.confirmAction}
                    variant="danger"
                  >
                    Disconnect
                  </Button>
                </View>
              </View>
            ) : null}
          </View>
        ))}
        {account.appsNotice === null ? null : (
          <Notice message={account.appsNotice} tone="danger" />
        )}
      </SectionCard>

      <Text style={styles.sectionTitle}>API tokens</Text>
      <SectionCard style={styles.card}>
        <Text style={styles.helperText}>
          A token lets a script or an agent use your data without signing in.
          Mai shows a new token once.
        </Text>
        {account.credentials.map((credential) => (
          <View key={credential.id} style={styles.credential}>
            <View style={styles.credentialText}>
              <Text style={styles.credentialName}>{credential.name}</Text>
              <Text style={styles.credentialMeta}>
                {credential.kind === "session" ? "Signed-in device" : "Token"}
                {" · "}
                {credential.scope}
                {credential.id === account.profile.caller.id
                  ? " · this phone"
                  : ""}
              </Text>
            </View>
            {credential.id === account.profile.caller.id ? null : (
              <IconButton
                accessibilityLabel={`Revoke ${credential.name}`}
                disabled={!idle}
                icon={Trash2}
                onPress={() =>
                  send(
                    AccountEvents.RevokeToken({ credentialId: credential.id })
                  )
                }
                variant="ghost"
              />
            )}
          </View>
        ))}
        {Option.isSome(revoking) ? (
          <Text style={styles.helperText}>Revoking…</Text>
        ) : null}
      </SectionCard>

      <Text style={styles.sectionTitle}>New token</Text>
      <SectionCard style={styles.card}>
        {Option.isSome(created) ? (
          <View style={styles.created}>
            <Notice
              message="Copy it now. Mai cannot show it again."
              title={`Token “${created.value.name}” created`}
              tone="success"
            />
            <Text selectable style={styles.token}>
              {created.value.token}
            </Text>
            <Button
              icon={Check}
              onPress={() => send(AccountEvents.DismissToken())}
            >
              I copied it
            </Button>
          </View>
        ) : (
          <>
            <Field
              autoCapitalize="none"
              autoCorrect={false}
              editable={!creating}
              label="Name"
              maxLength={64}
              placeholder="Agent on my laptop"
              value={account.tokenName}
              onChangeText={(name) =>
                send(AccountEvents.ChangeTokenName({ name }))
              }
            />
            <View style={styles.scopes}>
              {Scopes.map((option) => (
                <Button
                  key={option.scope}
                  disabled={creating}
                  onPress={() =>
                    send(
                      AccountEvents.ChangeTokenScope({ scope: option.scope })
                    )
                  }
                  style={styles.scope}
                  variant={
                    option.scope === account.tokenScope
                      ? "primary"
                      : "secondary"
                  }
                >
                  {option.label}
                </Button>
              ))}
            </View>
            <Text style={styles.helperText}>
              {ScopeDescription[account.tokenScope]}
            </Text>
            <Button
              disabled={account.tokenName.trim().length === 0 || !idle}
              icon={KeyRound}
              loading={creating}
              onPress={() => send(AccountEvents.CreateToken())}
            >
              Create token
            </Button>
          </>
        )}
        {account.notice === null ? null : (
          <Notice message={account.notice} tone="danger" />
        )}
      </SectionCard>
    </KeyboardAwareScrollView>
  );
}

function SignOutSection() {
  const [snapshot, send] = useSharedMachine(SessionMachineAtom);
  return (
    <Button
      icon={LogOut}
      loading={SessionStates.matches(snapshot, "SignedIn.SigningOut")}
      onPress={() => send(SessionEvents.SignOut())}
      variant="danger"
    >
      Sign out
    </Button>
  );
}

function Row({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text selectable style={styles.rowValue}>
        {value}
      </Text>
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
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  sectionTitle: {
    color: color.textSubtle,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    marginTop: spacing.sm,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  row: {
    gap: spacing.xs,
  },
  rowLabel: {
    color: color.textSubtle,
    fontSize: tokens.type.size.xs,
  },
  rowValue: {
    color: color.text,
    fontSize: tokens.type.size.md,
  },
  helperText: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.md,
  },
  credential: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  credentialText: {
    flex: 1,
    gap: spacing.xs,
  },
  credentialName: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
  },
  credentialMeta: {
    color: color.textSubtle,
    fontSize: tokens.type.size.xs,
  },
  created: {
    gap: spacing.md,
  },
  app: {
    gap: spacing.md,
  },
  confirm: {
    gap: spacing.sm,
  },
  confirmActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  confirmAction: {
    flex: 1,
  },
  token: {
    color: color.text,
    fontFamily: "Menlo",
    fontSize: tokens.type.size.sm,
  },
  scopes: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  scope: {
    flex: 1,
  },
});
