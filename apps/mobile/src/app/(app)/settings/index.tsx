import { IconTile } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { Page } from "@/components/ui/page";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import {
  ClipboardList,
  Database,
  History,
  UserRound,
} from "lucide-react-native";
import { View } from "react-native";

const SettingsSearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function SettingsScreen() {
  const search = useSchemaLocalSearchParams(SettingsSearchParams);

  if (Option.isNone(search)) {
    return <Redirect href="/" />;
  }

  const dateKey = search.value.dateKey;

  return (
    <Page
      back={{
        label: dateKey === undefined ? "Today" : dayBackLabel({ dateKey }),
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          if (dateKey === undefined) {
            router.replace("/");
            return;
          }

          router.replace({ pathname: "/days/[dateKey]", params: { dateKey } });
        },
      }}
      title="Settings"
    >
      <View>
        <ListRow
          accessibilityLabel="Meal plans"
          detail="Targets and meals of each day"
          divider={false}
          leading={<IconTile icon={ClipboardList} tone="accent" />}
          onPress={() => {
            router.push({
              pathname: "/plans",
              params:
                dateKey === undefined
                  ? { source: "settings" }
                  : { dateKey, source: "settings" },
            });
          }}
          title="Meal plans"
        />
        <ListRow
          accessibilityLabel="Activity"
          detail="Who changed your log, with undo"
          divider
          leading={<IconTile icon={History} tone="violet" />}
          onPress={() => {
            router.push("/settings/activity");
          }}
          title="Activity"
        />
        <ListRow
          accessibilityLabel="Account"
          detail="Connected apps, tokens and sign-in"
          divider
          leading={<IconTile icon={UserRound} tone="cool" />}
          onPress={() => {
            router.push("/settings/account");
          }}
          title="Account"
        />
        <ListRow
          accessibilityLabel="Data and backup"
          detail="Export, import and old phone data"
          divider
          leading={<IconTile icon={Database} tone="warm" />}
          onPress={() => {
            router.push("/backup");
          }}
          title="Data & backup"
        />
      </View>
    </Page>
  );
}
