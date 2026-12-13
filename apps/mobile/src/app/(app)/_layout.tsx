import { color } from "@/theme/tokens";
import { Stack } from "expo-router";

export default function SignedInLayout() {
  return (
    <Stack
      screenOptions={{
        animation: "none",
        headerShown: false,
        contentStyle: { backgroundColor: color.bg },
      }}
    />
  );
}
