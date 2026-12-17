import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { normalizeOwnerCode } from "../src/owner-code.ts";

const Script = fileURLToPath(
  new URL("../scripts/owner-code.ts", import.meta.url)
);

const CodePattern = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){6}$/;

const _run = (args: readonly string[]) =>
  Effect.callback<{
    readonly status: number;
    readonly stdout: string;
    readonly stderr: string;
  }>((resume) => {
    execFile(
      process.execPath,
      ["--experimental-strip-types", Script, ...args],
      { env: { ...process.env, INIT_CWD: "" } },
      (error, stdout, stderr) => {
        resume(
          Effect.succeed({
            status: error === null ? 0 : Number(error.code ?? 1),
            stdout,
            stderr,
          })
        );
      }
    );
  });

const _codeFrom = (stdout: string) =>
  stdout
    .split("\n")
    .map((line) => line.trim())
    .find((line) => CodePattern.test(line)) ?? "";

const _hashOf = (code: string) =>
  createHash("sha256").update(normalizeOwnerCode(code)).digest("hex");

const _tempDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "mai-owner-code-"))),
  (directory) =>
    Effect.promise(() => rm(directory, { recursive: true, force: true }))
);

const _read = (path: string) => Effect.promise(() => readFile(path, "utf8"));

describe("owner-code script", () => {
  it.effect(
    "writes the hash of a new code, keeps other lines and refuses to overwrite",
    () =>
      Effect.gen(function* () {
        const directory = yield* _tempDirectory;
        const envFile = join(directory, ".env");
        yield* Effect.promise(() =>
          writeFile(
            envFile,
            "# Mai\nEXPO_ACCESS_TOKEN=keep-me\nOWNER_CODE_HASH=\nOAUTH_REDIRECT_URIS=https://claude.ai/api/mcp/auth_callback\n"
          )
        );

        const first = yield* _run(["--file", envFile]);
        expect(first.status).toBe(0);
        const code = _codeFrom(first.stdout);
        expect(code).toMatch(CodePattern);
        expect(first.stdout).toMatch(/password manager/);
        const written = yield* _read(envFile);
        expect(written).toBe(
          `# Mai\nEXPO_ACCESS_TOKEN=keep-me\nOWNER_CODE_HASH=${_hashOf(code)}\nOAUTH_REDIRECT_URIS=https://claude.ai/api/mcp/auth_callback\n`
        );
        expect(written).not.toContain(code);
        expect(_hashOf(code.toLowerCase().replaceAll("-", ""))).toBe(
          _hashOf(code)
        );

        const again = yield* _run(["--file", envFile]);
        expect(again.status).not.toBe(0);
        expect(again.stderr).toMatch(/--rotate/);
        expect(_codeFrom(again.stdout)).toBe("");
        expect(yield* _read(envFile)).toBe(written);

        const rotated = yield* _run(["--file", envFile, "--rotate"]);
        expect(rotated.status).toBe(0);
        const next = _codeFrom(rotated.stdout);
        expect(next).toMatch(CodePattern);
        expect(next).not.toBe(code);
        const afterRotation = yield* _read(envFile);
        expect(afterRotation).toBe(
          written.replace(_hashOf(code), _hashOf(next))
        );
      }).pipe(Effect.scoped)
  );

  it.effect("creates the file, readable only by its owner", () =>
    Effect.gen(function* () {
      const directory = yield* _tempDirectory;
      const envFile = join(directory, ".env");
      const result = yield* _run(["--file", envFile]);
      expect(result.status).toBe(0);
      const code = _codeFrom(result.stdout);
      expect(yield* _read(envFile)).toBe(`OWNER_CODE_HASH=${_hashOf(code)}\n`);
      const info = yield* Effect.promise(() => stat(envFile));
      expect(info.mode & 0o777).toBe(0o600);
    }).pipe(Effect.scoped)
  );

  it.effect("gives different codes on every run", () =>
    Effect.gen(function* () {
      const directory = yield* _tempDirectory;
      const codes = yield* Effect.forEach([1, 2, 3], (run) =>
        _run(["--file", join(directory, `${run}.env`)]).pipe(
          Effect.map((result) => _codeFrom(result.stdout))
        )
      );
      expect(
        codes.filter((code, index) => codes.indexOf(code) === index)
      ).toHaveLength(3);
    }).pipe(Effect.scoped)
  );
});
