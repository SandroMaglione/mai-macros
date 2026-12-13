import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { SectionCard } from "@/components/ui/section-card";
import { useSharedMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import { Option } from "effect";
import { LogIn, Wrench } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

export default function SignInScreen() {
  const [snapshot, send] = useSharedMachine(SessionMachineAtom);
  const signedOut = SessionStates.get(snapshot, "SignedOut");
  const signingIn = SessionStates.get(snapshot, "SignedOut.SigningIn");
  const busy = Option.isSome(signingIn);
  const message = Option.flatMap(signedOut, (state) =>
    Option.fromNullishOr(state.message)
  );
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top", "bottom"]}
      >
        <AppHeader embedded shadow title="Sign in" />
        <KeyboardAwareScrollView
          alwaysBounceVertical={false}
          bottomOffset={spacing.lg}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.intro}>
            Mai keeps your food diary on your own server. Sign in to reach it
            from this phone.
          </Text>
          <SectionCard style={styles.card}>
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
            <Button
              disabled={busy}
              icon={LogIn}
              loading={Option.exists(
                signingIn,
                (state) => state.method === "GitHub"
              )}
              onPress={() => send(SessionEvents.SignInWithGitHub())}
            >
              Sign in with GitHub
            </Button>
            {__DEV__ ? (
              <Button
                disabled={busy}
                icon={Wrench}
                loading={Option.exists(
                  signingIn,
                  (state) => state.method === "Development"
                )}
                onPress={() => send(SessionEvents.SignInForDevelopment())}
                variant="secondary"
              >
                Development sign-in
              </Button>
            ) : null}
          </SectionCard>
          {Option.isSome(message) ? (
            <Notice
              message={message.value}
              title="Not signed in"
              tone="danger"
            />
          ) : null}
        </KeyboardAwareScrollView>
      </AppScreen>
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
  scrollContent: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  intro: {
    color: color.textMuted,
    fontSize: tokens.type.size.md,
    lineHeight: tokens.type.lineHeight.md,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
  },
});
