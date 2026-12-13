import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useSharedMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { spacing } from "@/theme/tokens";
import { Option } from "effect";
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
  return (
    <Page
      footer={
        <Button
          disabled={busy}
          icon={LogIn}
          loading={Option.exists(
            signingIn,
            (state) => state.method === "GitHub"
          )}
          onPress={() => send(SessionEvents.SignInWithGitHub())}
          style={styles.footerButton}
        >
          Sign in with GitHub
        </Button>
      }
      subtitle="Mai keeps your food diary on your own server. Sign in to reach it from this phone."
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
