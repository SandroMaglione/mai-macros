import { McpProtectedResourceMetadataPath } from "@mai/api/http/oauth";
import { HttpServerResponse } from "effect/http";

export const mcpChallenge = (options: {
  readonly origin: string;
  readonly invalidToken: boolean;
}) => {
  const metadata = `${options.origin}${McpProtectedResourceMetadataPath}`;
  const description = options.invalidToken
    ? "The access token is invalid, expired or revoked."
    : "A bearer token is required.";
  const parameters = [
    ...(options.invalidToken
      ? [`error="invalid_token"`, `error_description="${description}"`]
      : []),
    `resource_metadata="${metadata}"`,
    `scope="agent"`,
  ];
  return HttpServerResponse.jsonUnsafe(
    {
      error: options.invalidToken ? "invalid_token" : "unauthorized",
      error_description: description,
    },
    {
      status: 401,
      headers: {
        "www-authenticate": `Bearer ${parameters.join(", ")}`,
        "cache-control": "no-store",
      },
    }
  );
};
