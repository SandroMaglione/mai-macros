import { McpClient, McpProtocol } from "effect/ai";
import type { McpSchema } from "effect/ai";
import { Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient } from "effect/http";

import { BaseUrl, TestServer } from "./harness.ts";

export const miniflareFetch = Layer.unwrap(
  Effect.gen(function* () {
    const server = yield* TestServer;
    return Layer.succeed(FetchHttpClient.Fetch, async (input, init) => {
      const request = new Request(input, init);
      const response = await server.miniflare.dispatchFetch(request.url, {
        method: request.method,
        headers: Object.fromEntries(request.headers),
        body: request.body === null ? null : await request.bytes(),
        redirect: "manual",
      });
      return new Response(
        response.status === 204 ? null : await response.arrayBuffer(),
        {
          status: response.status,
          headers: Object.fromEntries(response.headers),
        }
      );
    });
  })
);

export type McpClientProtocol = Parameters<
  typeof McpClient.layerHttp
>[0]["protocol"];

export const mcpClientFor = (options: {
  readonly token: string;
  readonly protocol?: McpClientProtocol;
}) =>
  McpClient.layerHttp({
    name: "mai-test-client",
    version: "1.0.0",
    url: `${BaseUrl}/mcp`,
    protocol: options.protocol ?? McpProtocol.v2025_11_25,
    headers: { authorization: `Bearer ${options.token}` },
  }).pipe(Layer.provide(FetchHttpClient.layer), Layer.provide(miniflareFetch));

const TextContent = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.String,
});

export interface ToolCall {
  readonly isError: boolean;
  readonly text: string;
  readonly structured: unknown;
}

export const toolNames = Effect.gen(function* () {
  const client = yield* McpClient.McpClient;
  const tools = yield* client.listTools();
  return tools.map((tool) => tool.name);
});

export const listedTool = (name: string) =>
  Effect.gen(function* () {
    const client = yield* McpClient.McpClient;
    const tools = yield* client.listTools();
    const tool = tools.find((candidate) => candidate.name === name);
    return Option.fromNullishOr(tool);
  });

export const callTool = (options: {
  readonly name: string;
  readonly arguments: Record<string, unknown>;
  readonly tool?: McpSchema.Tool;
}) =>
  Effect.gen(function* () {
    const client = yield* McpClient.McpClient;
    const tool =
      options.tool ??
      Option.getOrUndefined(yield* listedTool(options.name)) ??
      (yield* Effect.die(`The tool ${options.name} is not listed.`));
    const result = yield* client.callTool({
      tool,
      arguments: options.arguments,
    });
    const text = result.content
      .flatMap((block) =>
        Option.toArray(Schema.decodeUnknownOption(TextContent)(block))
      )
      .map((block) => block.text)
      .join("\n");
    return {
      isError: result.isError === true,
      text,
      structured: result.structuredContent,
    } satisfies ToolCall;
  });

export const decodeStructured =
  <S extends Schema.Top>(schema: S) =>
  (call: ToolCall) =>
    call.isError
      ? Effect.die(`The tool refused: ${call.text}`)
      : Schema.decodeUnknownEffect(schema)(call.structured).pipe(Effect.orDie);
