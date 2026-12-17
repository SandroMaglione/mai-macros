import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useSharedMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { spacing } from "@/theme/tokens";
import { Option, Redacted } from "effect";
import { LogIn, Wrench } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

export default function SignInScreen() {
  const [snapshot, send] = useSharedMachine(SessionMachineAtom);
  const signedOut = SessionStates.get(snapshot, "SignedOut");
  const signingIn = SessionStates.get(snapshot, "SignedOut.SigningIn");
  const busy = Option.isSome(signingIn);
  const message = Option.flatMap(signedOut, (state) =>
    Option.fromNullishOr(state.message)
  );
  const ownerCode = Option.match(signedOut, {
    onNone: () => "",
    onSome: (state) => Redacted.value(state.ownerCode),
  });
  return (
    <Page
      footer={
        <Button
          disabled={busy}
          icon={LogIn}
          loading={Option.exists(
            signingIn,
            (state) => state.method === "OwnerCode"
          )}
          onPress={() => send(SessionEvents.SignInWithOwnerCode())}
          style={styles.footerButton}
        >
          Sign in
        </Button>
      }
      title="Sign in"
    >
      <Field
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        inputMode="url"
        label="Server address"
        placeholder="https://mai.example.com"
        value={snapshot.value.serverUrl}
        onChangeText={(serverUrl) =>
          send(SessionEvents.ChangeServerUrl({ serverUrl }))
        }
      />
      <Field
        autoCapitalize="characters"
        autoComplete="current-password"
        autoCorrect={false}
        editable={!busy}
        helperText="The code you saved when you set up the server."
        label="Owner code"
        onChangeText={(code) =>
          send(
            SessionEvents.ChangeOwnerCode({ ownerCode: Redacted.make(code) })
          )
        }
        onSubmitEditing={() => send(SessionEvents.SignInWithOwnerCode())}
        returnKeyType="go"
        secureTextEntry
        spellCheck={false}
        textContentType="password"
        value={ownerCode}
      />
      {Option.isSome(message) ? (
        <Notice message={message.value} title="Not signed in" tone="danger" />
      ) : null}
      {__DEV__ ? (
        <View style={styles.start}>
          <TextAction
            disabled={busy}
            icon={Wrench}
            label="Development sign-in"
            loading={Option.exists(
              signingIn,
              (state) => state.method === "Development"
            )}
            onPress={() => send(SessionEvents.SignInForDevelopment())}
            tone="muted"
          />
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  footerButton: {
    flex: 1,
  },
  start: {
    alignItems: "flex-start",
    marginTop: -spacing.md,
  },
});
