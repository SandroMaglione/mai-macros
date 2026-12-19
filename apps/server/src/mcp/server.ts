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

export const McpInstructions = `Mai is the owner's personal diary: what they eat, their weight, and trackers for everything else they want to look back on. Use it to log what they tell you and to answer questions about it.

- Dates: "today" is the owner's day in their own time zone, which the server knows. Every result names the date it resolved; repeat it when you confirm. Meals and tracker entries may go on a future day, up to a year ahead, when the owner plans ahead; weight only on today or an earlier day.
- The catalog holds only foods the owner or an agent added; it starts empty. Before logging a food, search it with search_foods and prefer a match over a one-off entry; if a similar food exists, use it. When nothing matches, create the food with create_food from its nutrition label, or from reliable nutrition data for a food without one, then log it. Use a one-off entry for something eaten once, such as a restaurant dish.
- Amounts: never invent them. If the owner did not say how much and a photo does not show it clearly, ask. Mark each amount honestly: amountAccuracy measured only when the owner stated, weighed or read it, estimated when you judged it. One-off nutrient values are recorded when they come from a label or the owner, estimated when you approximated them.
- Time eaten: when the owner tells you about food as they eat it or just after, log it with time now; when they say when they ate, pass that time as HH:MM. When they do not say or do not remember, leave time out: an entry without a time is normal, so never guess one. edit_entry can set or remove a time later.
- After a write, tell the owner what was recorded, whether it was measured or estimated, and what remains against today's targets, and offer to undo it (each write returns an activityId).
- Give every write a fresh idempotencyKey. Reuse a key only to retry the same call after an error or a lost response.
- Meal plans: list_plans shows the plans; create_plan and edit_plan change them, and set_day_plan puts a plan on a day. When the day already has entries, set_day_plan moves them unchanged to the meals you name in mealMoves, so never delete and log entries again to change a day's plan. Confirm new targets with the owner before saving them.
- Trackers: everything that is not food or weight goes in a tracker, water too: log it on the Water tracker in litres. Call list_trackers first and log to an existing tracker with log_tracker; a count takes an optional amount in the tracker's unit (minutes for durations), a score takes a whole number from 1 to 5, a note takes text and can be ongoing over several days until end_tracker_period ends it. Any entry can carry a short note with what the owner said. Never turn words into a score: ask for the number. Create a tracker with create_tracker only after the owner agrees to it, and never one that duplicates an existing tracker. get_timeline shows trackers, ongoing periods and weight over a range, for questions such as "how did I sleep after training?".
- Apart from plans, you can change, delete or undo only what this connection recorded. For anything else, ask the owner to use the Mai app.`;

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
