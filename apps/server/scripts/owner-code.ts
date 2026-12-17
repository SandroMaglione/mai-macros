import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  OwnerCodeLength,
  formatOwnerCode,
  normalizeOwnerCode,
} from "../src/owner-code.ts";

const Usage = `Usage: pnpm --filter @mai/server owner-code [--rotate] [--file <path>]

Creates the owner code, the one secret that signs the owner in on the phone and
approves MCP connections. It prints the code once and writes only its SHA-256
hash to apps/server/.env as OWNER_CODE_HASH.

  --rotate        Replace an existing OWNER_CODE_HASH with a new code.
  --file <path>   Write to another file instead of apps/server/.env.`;

const HashLine = /^\s*(?:export\s+)?OWNER_CODE_HASH\s*=(.*)$/;

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const parseArgs = (values: readonly string[]) => {
  let rotate = false;
  let file: string | undefined;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--rotate") {
      rotate = true;
    } else if (value === "--file") {
      file = values[index + 1] ?? fail(Usage);
      index += 1;
    } else if (value === "--help" || value === "-h") {
      process.stdout.write(`${Usage}\n`);
      process.exit(0);
    } else if (value !== "--") {
      fail(`Unknown argument: ${value}\n\n${Usage}`);
    }
  }
  return { rotate, file };
};

const readExisting = async (path: string) =>
  readFile(path, "utf8").then(
    (text) => ({ text }),
    (error: NodeJS.ErrnoException) =>
      error.code === "ENOENT"
        ? { text: "" }
        : fail(`Cannot read ${path}: ${error.message}`)
  );

const withHash = (options: {
  readonly text: string;
  readonly hash: string;
}) => {
  const lines = options.text === "" ? [] : options.text.split("\n");
  const entry = `OWNER_CODE_HASH=${options.hash}`;
  const index = lines.findIndex((line) => HashLine.test(line));
  if (index === -1) {
    const body =
      lines.length > 0 && lines.at(-1) === "" ? lines.slice(0, -1) : lines;
    return [...body, entry, ""].join("\n");
  }
  return lines
    .flatMap((line, position) =>
      position === index ? [entry] : HashLine.test(line) ? [] : [line]
    )
    .join("\n");
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const path =
    args.file === undefined
      ? fileURLToPath(new URL("../.env", import.meta.url))
      : resolve(process.env.INIT_CWD ?? process.cwd(), args.file);
  const existing = await readExisting(path);
  const current = existing.text
    .split("\n")
    .map((line) => HashLine.exec(line)?.[1]?.trim() ?? "")
    .find((value) => value !== "" && !value.startsWith("#"));
  if (current !== undefined && !args.rotate) {
    fail(
      `${path} already has an OWNER_CODE_HASH, so an owner code exists. It was not changed.\n` +
        "Keep using the code you saved. To replace it with a new one, run the script again with --rotate."
    );
  }
  const code = formatOwnerCode(randomBytes(OwnerCodeLength));
  const hash = createHash("sha256")
    .update(normalizeOwnerCode(code))
    .digest("hex");
  await writeFile(path, withHash({ text: existing.text, hash }), {
    encoding: "utf8",
    mode: 0o600,
  });
  process.stdout.write(
    [
      "",
      "Your Mai owner code (shown only this once):",
      "",
      `    ${code}`,
      "",
      "Store it in your password manager now. The server keeps only its hash,",
      "so a lost code cannot be shown again: you would have to rotate it.",
      "",
      `Wrote OWNER_CODE_HASH to ${path}.`,
      current === undefined
        ? "Deploy the server, then sign in on the phone with this code."
        : "Deploy the server for the new code to take effect. The old code stops working then;\nsigned-in phones and connections stay signed in until you revoke them.",
      "",
    ].join("\n")
  );
};

await main();
