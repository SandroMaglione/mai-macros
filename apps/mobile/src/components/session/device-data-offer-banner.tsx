import { Button } from "@/components/ui/button";
import { TextAction } from "@/components/ui/text-action";
import { useSharedMachine } from "@/hooks/use-machine";
import { SessionMachineAtom } from "@/lib/session-machine-atom";
import { SessionEvents, SessionStates } from "@/machines/session-machine";
import { color, radius, spacing, textStyle } from "@/theme/tokens";
import { Option } from "effect";
import { router } from "expo-router";
import { CloudUpload } from "lucide-react-native";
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
      <View style={styles.copy}>
        <Text style={styles.title}>Older data on this phone</Text>
        <Text style={styles.message}>
          {`${offer.value.foods} foods · ${offer.value.mealEntries} entries · ${offer.value.bodyWeightEntries} weights`}
        </Text>
      </View>
      <View style={styles.actions}>
        <TextAction
          label="Not now"
          onPress={() => send(SessionEvents.DismissDeviceDataOffer())}
          tone="muted"
        />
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
    gap: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: color.warmSoft,
    padding: spacing.lg,
  },
  copy: {
    gap: spacing.xxs,
  },
  title: {
    ...textStyle.bodyStrong,
    color: color.warm,
  },
  message: {
    ...textStyle.small,
    color: color.text,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.md,
  },
  action: {
    minWidth: 0,
    flex: 1,
  },
});
