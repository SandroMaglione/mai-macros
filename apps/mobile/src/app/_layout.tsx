import "react-native-gesture-handler";

import { LoadingView } from "@/components/ui/loading-view";
import { useMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionStates } from "@/machines/session-machine";
import { color } from "@/theme/tokens";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Appearance, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

Appearance.setColorScheme("dark");

export default function RootLayout() {
  const [snapshot] = useMachine(() => SessionMachineAtom);
  const signedIn = SessionStates.matches(snapshot, "SignedIn");
  const restoring = SessionStates.matches(snapshot, "Restoring");
  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <Stack
          screenOptions={{
            animation: "none",
            headerShown: false,
            contentStyle: { backgroundColor: color.bg },
          }}
        >
          <Stack.Protected guard={signedIn} redirectTo="sign-in">
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn} redirectTo="(app)">
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
        </Stack>
        {restoring ? (
          <View style={styles.splash}>
            <LoadingView />
          </View>
        ) : null}
        <StatusBar style="light" />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.bg,
  },
  splash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: color.bg,
  },
});
