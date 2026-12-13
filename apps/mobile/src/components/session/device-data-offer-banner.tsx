import { Button } from "@/components/ui/button";
import { useSharedMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import { Option } from "effect";
import { router } from "expo-router";
import { CloudUpload, X } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

export function DeviceDataOfferBanner() {
  const [snapshot, send] = useSharedMachine(SessionMachineAtom);
  const offer = Option.flatMap(
    SessionStates.get(snapshot, "SignedIn"),
    (state) => Option.fromNullishOr(state.deviceDataOffer)
  );

  if (Option.isNone(offer)) {
    return null;
  }

  return (
    <View style={styles.root}>
      <Text style={styles.title}>This phone has data from before</Text>
      <Text style={styles.message}>
        {offer.value.foods} foods, {offer.value.mealEntries} entries and{" "}
        {offer.value.bodyWeightEntries} weights are stored only on this phone.
      </Text>
      <View style={styles.actions}>
        <Button
          icon={X}
          onPress={() => send(SessionEvents.DismissDeviceDataOffer())}
          style={styles.action}
          variant="secondary"
        >
          Not now
        </Button>
        <Button
          icon={CloudUpload}
          onPress={() => {
            router.push("/device-data");
          }}
          style={styles.action}
        >
          Upload
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: color.warningBorder,
    borderRadius: radius.md,
    backgroundColor: color.warningBg,
    padding: spacing.md,
  },
  title: {
    color: color.warningText,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
  },
  message: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.md,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  action: {
    flex: 1,
  },
});
