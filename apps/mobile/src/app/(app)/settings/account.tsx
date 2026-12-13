import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Surface } from "@/components/ui/surface";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import {
  connectionShortLabel,
  scopeDescription,
  scopeLabel,
  tokenScopeOptions,
} from "@/lib/account-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  AccountEvents,
  AccountMachine,
  AccountStates,
} from "@/machines/account-machine";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { Array, Option } from "effect";
import { router } from "expo-router";
import {
  Check,
  ChevronRight,
  KeyRound,
  Plus,
  Smartphone,
  Sparkles,
} from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

const _dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export default function AccountScreen() {
  const [snapshot, send] = useMachine(() => MachineAtoms.make(AccountMachine));
  const open = AccountStates.get(snapshot, "Open");
  const ready = AccountStates.get(snapshot, "Open.Ready");
  const failed = AccountStates.get(snapshot, "Open.Failed");
  const connection = Option.match(open, {
    onNone: () => "Connecting" as const,
    onSome: (value) => value.connection,
  });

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
      footer={
        <Pressable
          accessibilityHint="Opens the server address, time zone and sign out"
          accessibilityLabel={`Server and sign-in, ${connectionShortLabel[connection]}`}
          accessibilityRole="button"
          onPress={() => {
            router.push("/settings/server");
          }}
          style={({ pressed }) => [
            styles.serverRow,
            pressed ? styles.pressed : null,
          ]}
        >
          <Text style={styles.serverLabel}>Server & sign-in</Text>
          <View style={styles.serverStatus}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    connection === "Live"
                      ? color.ok
                      : connection === "Offline"
                        ? color.dangerText
                        : color.textMuted,
                },
              ]}
            />
            <Text style={styles.serverValue}>
              {connectionShortLabel[connection]}
            </Text>
            <ChevronRight color={color.textMuted} size={16} strokeWidth={2} />
          </View>
        </Pressable>
      }
      title="Account"
    >
      {Option.isSome(failed) ? (
        <RetryNotice
          message={failed.value.message}
          onRetry={() => send(AccountEvents.Retry())}
          title="Account unavailable"
        />
      ) : Option.isNone(ready) ? (
        <LoadingView message="Loading account" />
      ) : (
        <AccountContent send={send} snapshot={snapshot} />
      )}
    </Page>
  );
}

function AccountContent({
  send,
  snapshot,
}: {
  readonly send: (
    event: ReturnType<
      Extract<
        (typeof AccountEvents)[keyof typeof AccountEvents],
        (...args: never[]) => unknown
      >
    >
  ) => void;
  readonly snapshot: Parameters<typeof AccountStates.get>[0];
}) {
  const ready = AccountStates.get(snapshot, "Open.Ready");
  const created = AccountStates.get(snapshot, "Open.Ready.Created");
  const confirmingRevoke = AccountStates.get(
    snapshot,
    "Open.Ready.ConfirmingRevoke"
  );
  const revoking = AccountStates.get(snapshot, "Open.Ready.Revoking");
  const pendingRevoke = Option.orElse(
    Option.map(confirmingRevoke, (state) => state.credentialId),
    () => Option.map(revoking, (state) => state.credentialId)
  );
  const confirmingDisconnect = AccountStates.get(
    snapshot,
    "Open.Ready.ConfirmingDisconnect"
  );
  const disconnecting = AccountStates.get(snapshot, "Open.Ready.Disconnecting");
  const pendingDisconnect = Option.orElse(
    Option.map(confirmingDisconnect, (state) => state.connectionId),
    () => Option.map(disconnecting, (state) => state.connectionId)
  );
  const composing = AccountStates.matches(snapshot, "Open.Ready.Composing");
  const creating = AccountStates.matches(snapshot, "Open.Ready.Creating");
  const idle = AccountStates.matches(snapshot, "Open.Ready.Idle");

  if (Option.isNone(ready)) {
    return null;
  }

  const account = ready.value;
  const tokens = account.credentials.filter(
    (credential) => credential.kind === "token"
  );
  const devices = account.credentials.filter(
    (credential) => credential.kind === "session"
  );

  return (
    <>
      <Group title="Connected AI apps">
        {Array.isReadonlyArrayNonEmpty(account.apps) ? (
          <View>
            {account.apps.map((app, index) => {
              const pending = Option.contains(pendingDisconnect, app.id);

              return (
                <ListRow
                  below={
                    pending ? (
                      <ConfirmRemoval
                        busy={Option.isSome(disconnecting)}
                        confirmLabel="Disconnect"
                        message={`${app.clientName} loses access at once and must be approved again to come back. What it already wrote stays.`}
                        onCancel={() => send(AccountEvents.CancelDisconnect())}
                        onConfirm={() =>
                          send(AccountEvents.ConfirmDisconnect())
                        }
                        title={`Disconnect ${app.clientName}?`}
                      />
                    ) : (
                      <Text style={styles.description}>
                        {scopeDescription[app.scope]}
                        {"\n"}
                        {app.lastUsedAt === null
                          ? "Not used yet"
                          : `Last used ${_dateTime.format(new Date(app.lastUsedAt))}`}
                      </Text>
                    )
                  }
                  detail={scopeLabel[app.scope]}
                  divider={index > 0}
                  key={app.id}
                  leading={<IconTile icon={Sparkles} tone="violet" />}
                  title={app.clientName}
                  trailing={
                    pending ? null : (
                      <TextAction
                        accessibilityLabel={`Disconnect ${app.clientName}`}
                        disabled={!idle}
                        label="Disconnect"
                        onPress={() =>
                          send(
                            AccountEvents.AskDisconnect({
                              connectionId: app.id,
                            })
                          )
                        }
                        tone="danger"
                      />
                    )
                  }
                />
              );
            })}
          </View>
        ) : (
          <Text style={styles.empty}>
            No apps connected. An app asks for your approval when it connects.
          </Text>
        )}
        {account.appsNotice === null ? null : (
          <Notice message={account.appsNotice} tone="danger" />
        )}
      </Group>

      <Group
        action={
          composing || creating || Option.isSome(created) ? undefined : (
            <TextAction
              disabled={!idle}
              icon={Plus}
              label="New token"
              onPress={() => send(AccountEvents.StartToken())}
            />
          )
        }
        lined
        title="API tokens"
      >
        {Option.isSome(created) ? (
          <Surface style={styles.created} tone="cool">
            <Text style={styles.createdTitle}>
              {`“${created.value.name}” is ready`}
            </Text>
            <Text style={styles.description}>
              Copy it now. Mai shows a token only once.
            </Text>
            <Text selectable style={styles.token}>
              {created.value.token}
            </Text>
            <Button
              icon={Check}
              onPress={() => send(AccountEvents.DismissToken())}
            >
              I copied it
            </Button>
          </Surface>
        ) : null}
        {composing || creating ? (
          <View style={styles.form}>
            <Field
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              editable={!creating}
              label="Name"
              maxLength={64}
              onChangeText={(name) =>
                send(AccountEvents.ChangeTokenName({ name }))
              }
              placeholder="Agent on my laptop"
              value={account.tokenName}
            />
            <SegmentedControl
              accessibilityRole="radiogroup"
              disabled={creating}
              onSelect={(scope) =>
                send(AccountEvents.ChangeTokenScope({ scope }))
              }
              options={tokenScopeOptions}
              selected={account.tokenScope}
              tone="neutral"
            />
            <Text style={styles.description}>
              {scopeDescription[account.tokenScope]}
            </Text>
            {account.notice === null ? null : (
              <Notice message={account.notice} tone="danger" />
            )}
            <View style={styles.actions}>
              <Button
                disabled={creating}
                onPress={() => send(AccountEvents.CancelToken())}
                style={styles.action}
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                disabled={account.tokenName.trim().length === 0}
                icon={KeyRound}
                loading={creating}
                onPress={() => send(AccountEvents.CreateToken())}
                style={styles.action}
              >
                Create
              </Button>
            </View>
          </View>
        ) : null}
        {Array.isReadonlyArrayNonEmpty(tokens) ? (
          <View>
            {tokens.map((credential, index) => (
              <CredentialRow
                busy={Option.isSome(revoking)}
                canRevoke={idle}
                confirming={Option.contains(pendingRevoke, credential.id)}
                detail={scopeLabel[credential.scope]}
                divider={index > 0}
                key={credential.id}
                kind="token"
                name={credential.name}
                onAsk={() =>
                  send(
                    AccountEvents.RevokeToken({ credentialId: credential.id })
                  )
                }
                onCancel={() => send(AccountEvents.CancelRevoke())}
                onConfirm={() => send(AccountEvents.ConfirmRevoke())}
              />
            ))}
          </View>
        ) : composing || creating ? null : (
          <Text style={styles.empty}>
            No tokens. A token lets a script or an agent use your data without
            signing in.
          </Text>
        )}
        {composing || creating || account.notice === null ? null : (
          <Notice message={account.notice} tone="danger" />
        )}
      </Group>

      <Group lined title="Signed-in devices">
        <View>
          {devices.map((credential, index) => {
            const own = credential.id === account.profile.caller.id;

            return own ? (
              <ListRow
                detail="This phone"
                divider={index > 0}
                key={credential.id}
                leading={<IconTile icon={Smartphone} tone="cool" />}
                title={credential.name}
              />
            ) : (
              <CredentialRow
                busy={Option.isSome(revoking)}
                canRevoke={idle}
                confirming={Option.contains(pendingRevoke, credential.id)}
                detail={
                  credential.lastUsedAt === null
                    ? "Signed in"
                    : `Last used ${_dateTime.format(new Date(credential.lastUsedAt))}`
                }
                divider={index > 0}
                key={credential.id}
                kind="device"
                name={credential.name}
                onAsk={() =>
                  send(
                    AccountEvents.RevokeToken({ credentialId: credential.id })
                  )
                }
                onCancel={() => send(AccountEvents.CancelRevoke())}
                onConfirm={() => send(AccountEvents.ConfirmRevoke())}
              />
            );
          })}
        </View>
      </Group>
    </>
  );
}

function CredentialRow({
  busy,
  canRevoke,
  confirming,
  detail,
  divider,
  kind,
  name,
  onAsk,
  onCancel,
  onConfirm,
}: {
  readonly busy: boolean;
  readonly canRevoke: boolean;
  readonly confirming: boolean;
  readonly detail: string;
  readonly divider: boolean;
  readonly kind: "device" | "token";
  readonly name: string;
  readonly onAsk: () => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <ListRow
      below={
        confirming ? (
          <ConfirmRemoval
            busy={busy}
            confirmLabel={kind === "token" ? "Revoke" : "Sign out"}
            message={
              kind === "token"
                ? `Anything using ${name} is refused from its next request. What it already wrote stays.`
                : `${name} is signed out at its next request.`
            }
            onCancel={onCancel}
            onConfirm={onConfirm}
            title={kind === "token" ? `Revoke ${name}?` : `Sign out ${name}?`}
          />
        ) : null
      }
      detail={detail}
      divider={divider}
      leading={
        <IconTile
          icon={kind === "token" ? KeyRound : Smartphone}
          tone={kind === "token" ? "warm" : "cool"}
        />
      }
      title={name}
      trailing={
        confirming ? null : (
          <TextAction
            accessibilityLabel={`${kind === "token" ? "Revoke" : "Sign out"} ${name}`}
            disabled={!canRevoke}
            label={kind === "token" ? "Revoke" : "Sign out"}
            onPress={onAsk}
            tone="danger"
          />
        )
      }
    />
  );
}

function ConfirmRemoval({
  busy,
  confirmLabel,
  message,
  onCancel,
  onConfirm,
  title,
}: {
  readonly busy: boolean;
  readonly confirmLabel: string;
  readonly message: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly title: string;
}) {
  return (
    <View style={styles.confirm}>
      <Notice message={message} title={title} tone="warning" />
      <View style={styles.actions}>
        <Button
          disabled={busy}
          onPress={onCancel}
          style={styles.action}
          variant="secondary"
        >
          Keep
        </Button>
        <Button
          loading={busy}
          onPress={onConfirm}
          style={styles.action}
          variant="danger"
        >
          {confirmLabel}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  description: {
    ...textStyle.small,
  },
  empty: {
    ...textStyle.small,
    paddingVertical: spacing.sm,
  },
  form: {
    gap: spacing.lg,
    paddingVertical: spacing.sm,
  },
  created: {
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  createdTitle: {
    ...textStyle.bodyStrong,
  },
  token: {
    ...textStyle.small,
    color: color.text,
    fontFamily: "Menlo",
  },
  confirm: {
    gap: spacing.md,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  action: {
    flex: 1,
  },
  serverRow: {
    minHeight: layout.minTapTarget + spacing.md,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  serverLabel: {
    ...textStyle.body,
  },
  serverStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  statusDot: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: spacing.xs,
  },
  serverValue: {
    ...textStyle.small,
  },
  pressed: {
    opacity: 0.72,
  },
});
