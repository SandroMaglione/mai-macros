import { DateTime, Option, Schema } from "effect";

export const IanaTimeZone = Schema.String.check(
  Schema.makeFilter(
    (zone: string) => Option.isSome(DateTime.zoneMakeNamed(zone)),
    {
      expected: "an IANA time zone identifier, such as Europe/Rome",
    }
  )
).pipe(Schema.brand("IanaTimeZone"));
export type IanaTimeZone = typeof IanaTimeZone.Type;
