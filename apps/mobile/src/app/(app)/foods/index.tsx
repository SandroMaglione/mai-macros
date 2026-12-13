import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dayBackLabel } from "@/lib/date-labels";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Plus } from "lucide-react-native";

import { ManageFoodsPanelLoader } from "./edit";

const FoodsSearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function FoodsScreen() {
  const search = useSchemaLocalSearchParams(FoodsSearchParams);

  if (Option.isNone(search)) {
    return <Redirect href="/" />;
  }

  const dateKey = search.value.dateKey;

  return (
    <Page
      back={{
        label: dateKey === undefined ? "Today" : dayBackLabel({ dateKey }),
        onPress: () => {
          if (dateKey === undefined) {
            router.replace("/");
            return;
          }

          router.replace({ pathname: "/days/[dateKey]", params: { dateKey } });
        },
      }}
      flush
      scroll={false}
      title="Foods"
      titleAction={
        <TextAction
          accessibilityLabel="Create food"
          icon={Plus}
          label="New food"
          onPress={() => {
            router.push({
              pathname: "/foods/new",
              params: {
                source: "foods",
                ...(dateKey === undefined ? {} : { dateKey }),
              },
            });
          }}
        />
      }
    >
      <ManageFoodsPanelLoader dateKey={dateKey} />
    </Page>
  );
}
