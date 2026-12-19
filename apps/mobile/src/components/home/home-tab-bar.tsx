import { MaiMark } from "@/components/ui/mai-mark";
import { TabBar } from "@/components/ui/tab-bar";
import type * as Domain from "@mai/nutrition/domain";
import { router } from "expo-router";
import { Apple, CalendarCheck, Settings } from "lucide-react-native";

export function HomeTabBar({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return (
    <TabBar
      items={[
        {
          icon: ({ colorValue }) => (
            <MaiMark colorValue={colorValue} size={20} />
          ),
          key: "home",
          label: "Home",
          onPress: () => {
            router.replace("/");
          },
        },
        {
          icon: ({ colorValue }) => (
            <CalendarCheck color={colorValue} size={21} strokeWidth={1.8} />
          ),
          key: "events",
          label: "Trackers",
          onPress: () => {
            router.push({ pathname: "/events", params: { dateKey } });
          },
        },
        {
          icon: ({ colorValue }) => (
            <Apple color={colorValue} size={21} strokeWidth={1.8} />
          ),
          key: "foods",
          label: "Foods",
          onPress: () => {
            router.push({ pathname: "/foods", params: { dateKey } });
          },
        },
        {
          icon: ({ colorValue }) => (
            <Settings color={colorValue} size={21} strokeWidth={1.8} />
          ),
          key: "settings",
          label: "Settings",
          onPress: () => {
            router.push({ pathname: "/settings", params: { dateKey } });
          },
        },
      ]}
      selected="home"
    />
  );
}
