import { Caller, CurrentCaller } from "@mai/api/caller";
import { McpPath } from "@mai/api/http/oauth";
import { ReadTools, WriteTools } from "@mai/api/mcp/tools";
import { scopeAllows } from "@mai/api/scopes";
import { Effect, Layer, Option, Schema } from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import { HttpRouter, HttpServerRequest } from "effect/http";

import { bearerFromHeader } from "../authorize.ts";
import { originOf } from "../urls.ts";
import { ClientAddressHeader } from "../limits.ts";
import { ActiveCaller } from "../services/active-caller.ts";
import { AuthFailures } from "../services/auth-failures.ts";
import { Credentials } from "../services/credentials.ts";
import { mcpChallenge } from "./challenge.ts";
import { McpToolsLayer } from "./handlers.ts";
import { OwnerDay } from "./owner-day.ts";

export const McpInstructions = `Mai is the owner's personal diary: what they eat, their weight, and trackers for everything else they want to look back on. Use it to log what they tell you, to correct it, and to answer questions about it. You can do nearly everything the owner can do in the app; act on what they ask for, and nothing else.

- Dates: "today" is the owner's day in their own time zone, which the server knows. Every result names the date it resolved; repeat it when you confirm. Meals and tracker entries may go on a future day, up to a year ahead, when the owner plans ahead; weight only on today or an earlier day.
- Times: food and tracker entries take a time: now when the owner tells you as it happens, HH:MM, ~HH:MM when they know only about when, or morning, afternoon, evening or night. When they do not say or do not remember, leave time out: an entry without a time is normal, and an unknown time is never the time of the message. Never guess one. The owner taps entries in the app after the fact, so those have no time; add one with edit_entry or edit_tracker_entry when they tell you. Weight has a day, not a time.
- The catalog holds only foods the owner or an agent added. Before logging a food, search it with search_foods and prefer a match over a one-off entry; if a similar food exists, use it. When nothing matches, create the food with create_food from its nutrition label, or from reliable nutrition data for a food without one, then log it. Use a one-off entry for something eaten once, such as a restaurant dish. get_food shows everything saved about a food; correcting a food or a portion also corrects its past entries, so tell the owner how many.
- Amounts: never invent them. If the owner did not say how much and a photo does not show it clearly, ask. Mark each amount honestly: amountAccuracy measured only when the owner stated, weighed or read it, estimated when you judged it. One-off nutrient values are recorded when they come from a label or the owner, estimated when you approximated them.
- Day status: a day is eating, fasting or not-recorded, set with set_day_status. fasting means the owner ate nothing on purpose; it takes no food and counts as 0 kcal in the maintenance estimate. not-recorded means the food log is missing or only partial: the day keeps its food and stays out of averages. Never read a day without food as a fast; ask.
- Trackers: everything that is not food or weight goes in a tracker, water too: log it on the Water tracker in litres. Call list_trackers first and use what is there. A count takes an optional amount in the tracker's unit (minutes for durations), a score takes a whole number from 1 to 5, a note takes text. Never turn words into a score: ask for the number.
- Attributes: a tracker can define structured details for its entries: one option of a choice, yes or no, or a number, such as Coffee with Type (espresso, americano) and Caffeinated. Send them in attributes with the names and options list_trackers gives; all are optional, so send only what the owner said. Use the note for what no attribute covers.
- Shape of trackers: things that exclude each other are options of one choice; things that can be true together are separate attributes or separate trackers. Before you add a tracker, an attribute or an option, look at what exists and extend it rather than add something close to it, then propose it to the owner and create it after they agree.
- Context over several days, such as travel, sickness or a holiday, is a note tracker with an ongoing entry until end_tracker_period ends it. Different contexts can overlap; two periods of the same one cannot. Fasting is a day status, not a tracker.
- Looking back: get_timeline shows what happened in order, food included, for questions about what came before or after something, such as "how did I sleep after training?". get_period_summary gives averages, targets, weight trend and the maintenance estimate. Entries without a time say nothing about order, and one coincidence is not a cause.
- Meal plans: list_plans shows the plans; create_plan and edit_plan change them, and set_day_plan puts a plan on a day. When the day already has entries, set_day_plan moves them unchanged to the meals you name in mealMoves, so never delete and log entries again to change a day's plan. Confirm new targets with the owner before saving them.
- After a write, tell the owner what was recorded, whether it was measured or estimated, and what remains against today's targets, and offer to undo it. Each write returns an activityId; undo reverses any write, the owner's own too, and recent_activity lists them with who made them. Confirm before you delete or change several things at once.
- Give every write a fresh idempotencyKey. Reuse a key only to retry the same call after an error or a lost response.
- Only in the app: importing a backup and managing sign-ins and connections.`;

const _isWriter = McpServer.visibility(() =>
  Effect.map(Effect.service(CurrentCaller), (caller) =>
    scopeAllows({ granted: caller.scope, required: "agent" })
  )
);

const McpAuthentication = HttpRouter.middleware<{
  provides: CurrentCaller;
}>()(
  Effect.gen(function* () {
    const credentials = yield* Credentials;
    const failures = yield* AuthFailures;
    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const origin = originOf(request);
        const token = bearerFromHeader(request.headers.authorization);
        const clientAddress = request.headers[ClientAddressHeader] ?? "unknown";
        if (Option.isNone(token)) {
          return mcpChallenge({ origin, invalidToken: false });
        }
        const caller = yield* credentials.authenticate(token.value).pipe(
          Effect.tapErrorTag("Unauthenticated", () =>
            failures.record(clientAddress)
          ),
          Effect.option,
          Effect.orDie
        );
        if (Option.isNone(caller)) {
          return mcpChallenge({ origin, invalidToken: true });
        }
        const mcpCaller = scopeAllows({
          granted: caller.value.scope,
          required: "agent",
        })
          ? new Caller({ ...caller.value, scope: "agent" })
          : caller.value;
        return yield* httpEffect.pipe(
          Effect.provideService(CurrentCaller, mcpCaller),
          Effect.provideService(ActiveCaller, Option.some(mcpCaller))
        );
      });
  })
);

const DailyReview = McpServer.prompt({
  name: "daily_review",
  title: "Review a day",
  description:
    "Review one diary day against its targets and point out what is missing or estimated.",
  parameters: {
    date: Schema.optional(Schema.String).annotate({
      description: "YYYY-MM-DD, today or yesterday. Default today.",
    }),
  },
  content: ({ date }) =>
    Effect.succeed(
      `Review my Mai diary for ${date ?? "today"}. Call get_day, then tell me in a few sentences: what I ate by meal, my totals against each target and what remains, which entries are estimated, and anything that looks missing, such as a meal with no entries, no Water entry or no weight. If something seems wrong, ask me before changing it; do not log anything unless I say so.`
    ),
});

export const McpRoutes = McpServer.layerHttp({
  name: "mai",
  version: "1.0.0",
  description: "The owner's Mai food diary.",
  instructions: McpInstructions,
  path: McpPath,
  protocols: [
    McpProtocol.v2026_07_28,
    McpProtocol.v2025_11_25,
    McpProtocol.v2025_06_18,
    McpProtocol.v2025_03_26,
  ],
  maxSessions: 256,
  registrations: Layer.mergeAll(
    McpServer.toolkit(ReadTools),
    McpServer.toolkit(WriteTools).pipe(Layer.provide(_isWriter.layer)),
    DailyReview
  ),
}).pipe(
  Layer.provide(McpToolsLayer),
  Layer.provide(McpAuthentication.layer),
  Layer.provide(OwnerDay.layer)
);
