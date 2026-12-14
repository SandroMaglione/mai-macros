import { Row } from "@/components/ui/row";
import { Page } from "@/components/ui/page";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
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
        <Row
          divider={false}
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
        <Row
          divider
          onPress={() => {
            router.push("/settings/activity");
          }}
          title="Activity"
        />
        <Row
          divider
          onPress={() => {
            router.push("/settings/account");
          }}
          title="Account"
        />
        <Row
          accessibilityLabel="Data and backup"
          divider
          onPress={() => {
            router.push("/backup");
          }}
          title="Data & backup"
        />
      </View>
    </Page>
  );
}
