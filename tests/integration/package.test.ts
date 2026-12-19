import { expect, test } from "bun:test";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

function run(command: string[], cwd: string): string {
  const result = Bun.spawnSync(command, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `Command failed: ${command.join(" ")}\n${result.stderr.toString()}\n${result.stdout.toString()}`,
    );
  }
  return result.stdout.toString();
}

test("a separate Bun project installs the tarball and checks runtime and type contracts", () => {
  const temporary = mkdtempSync(join(tmpdir(), "outcome-consumer-"));
  try {
    run(
      [
        process.execPath,
        "pm",
        "pack",
        "--ignore-scripts",
        "--destination",
        temporary,
      ],
      root,
    );
    const archive = readdirSync(temporary).find((name) =>
      name.endsWith(".tgz"),
    );
    if (!archive) throw new Error("Package archive was not produced.");
    const consumer = join(temporary, "consumer");
    cpSync(join(root, "tests", "fixtures", "package-consumer"), consumer, {
      recursive: true,
    });
    writeFileSync(
      join(consumer, "package.json"),
      JSON.stringify({
        name: "outcome-consumer",
        type: "module",
        private: true,
        dependencies: { outcome: `file:${join(temporary, archive)}` },
      }),
    );
    // Exercise shared storage in a disposable cache, without changing the maintainer's cache.
    writeFileSync(
      join(consumer, "bunfig.toml"),
      '[install]\nlinker = "isolated"\nglobalStore = true\n',
    );
    run(
      [
        process.execPath,
        "install",
        "--offline",
        "--ignore-scripts",
        "--cache-dir",
        join(temporary, "cache"),
      ],
      consumer,
    );
    expect(existsSync(join(consumer, "bun.lock"))).toBe(true);

    // Reuse the pinned development compiler; it resolves imports from the consumer's package.
    run(
      [
        process.execPath,
        join(root, "node_modules", "typescript", "bin", "tsc"),
        "--noEmit",
        "-p",
        join(consumer, "tsconfig.json"),
      ],
      consumer,
    );
    const output = run(
      [
        process.execPath,
        "--no-install",
        "--eval",
        'const { observed } = await import("./consumer.ts"); console.log(JSON.stringify(observed));',
      ],
      consumer,
    );
    const observed: unknown = JSON.parse(output);
    expect(observed).toEqual({
      success: 42,
      missing: "missing",
      unwrapError: true,
    });

    const installedPackage = join(consumer, "node_modules", "outcome");
    const installedFiles = readdirSync(installedPackage).sort();
    expect(installedFiles).toEqual([
      "LICENSE",
      "README.md",
      "package.json",
      "src",
    ]);
    expect(readFileSync(join(installedPackage, "LICENSE"), "utf8")).toBe(
      readFileSync(join(root, "LICENSE"), "utf8"),
    );
    const metadata: unknown = JSON.parse(
      readFileSync(join(installedPackage, "package.json"), "utf8"),
    );
    expect(metadata).toMatchObject({
      license: "MIT",
      repository: {
        type: "git",
        url: "git+https://github.com/ggonzalesd/outcome.git",
      },
    });
    expect(existsSync(join(consumer, "node_modules", "typescript"))).toBe(
      false,
    );
    expect(existsSync(join(consumer, "node_modules", "@types"))).toBe(false);
  } finally {
    // This directory was created by this test; no project files are removed.
    rmSync(temporary, { recursive: true, force: true });
  }
});

test("outcome-ts preserves public entries, types, and class identity in Bun and Node", () => {
  const temporary = mkdtempSync(join(tmpdir(), "outcome-built-consumer-"));
  try {
    run([process.execPath, "run", "build"], root);
    run(
      [
        process.execPath,
        "pm",
        "pack",
        "--ignore-scripts",
        "--destination",
        temporary,
      ],
      join(root, "dist"),
    );
    const archive = readdirSync(temporary).find((name) =>
      name.endsWith(".tgz"),
    );
    if (!archive) throw new Error("Built package archive was not produced.");
    const consumer = join(temporary, "consumer");
    cpSync(join(root, "tests", "fixtures", "package-consumer"), consumer, {
      recursive: true,
    });
    for (const fixture of ["consumer.ts", "contracts.ts"]) {
      const path = join(consumer, fixture);
      const source = readFileSync(path, "utf8");
      writeFileSync(
        path,
        source
          .replaceAll('"outcome"', '"outcome-ts"')
          .replaceAll('"outcome/', '"outcome-ts/'),
      );
    }
    writeFileSync(
      join(consumer, "package.json"),
      JSON.stringify({
        name: "outcome-built-consumer",
        type: "module",
        private: true,
        dependencies: { "outcome-ts": `file:${join(temporary, archive)}` },
      }),
    );
    run(
      [
        process.execPath,
        "install",
        "--offline",
        "--ignore-scripts",
        "--cache-dir",
        join(temporary, "cache"),
      ],
      consumer,
    );
    run(
      [
        process.execPath,
        join(root, "node_modules", "typescript", "bin", "tsc"),
        "--noEmit",
        "-p",
        join(consumer, "tsconfig.json"),
      ],
      consumer,
    );
    run(
      [
        process.execPath,
        join(root, "node_modules", "typescript", "bin", "tsc"),
        "--noEmit",
        "-p",
        join(consumer, "tsconfig.json"),
        "--module",
        "NodeNext",
        "--moduleResolution",
        "NodeNext",
      ],
      consumer,
    );
    const output = run(
      [
        process.execPath,
        "--no-install",
        "--eval",
        'const { observed } = await import("./consumer.ts"); console.log(JSON.stringify(observed));',
      ],
      consumer,
    );
    const expected = {
      success: 42,
      missing: "missing",
      unwrapError: true,
    };
    expect(JSON.parse(output)).toEqual(expected);
    const entry = readFileSync(join(consumer, "consumer.ts"), "utf8");
    writeFileSync(
      join(consumer, "consumer.mjs"),
      new Bun.Transpiler({ loader: "ts" }).transformSync(entry),
    );
    run(
      [
        "node",
        "--input-type=module",
        "--eval",
        `import assert from "node:assert/strict"; import { observed } from "./consumer.mjs"; assert.deepEqual(observed, ${JSON.stringify(expected)});`,
      ],
      consumer,
    );
    const contracts = join(consumer, "contracts.ts");
    writeFileSync(
      contracts,
      [
        'import { Option } from "outcome-ts/option";',
        'import { Result } from "outcome-ts/result";',
        "const start = Result.Ok(1);",
        "start.andThen(async (value) => Result.Ok(value));",
        "void start.andThenAsync(async (value) => String(value));",
        "start.andThen((value: string) => Result.Ok(value));",
        "start.ifSuccess((value) => Promise.resolve(value));",
        "Option.Some(1).ifSome((value) => value > 0 ? value : Promise.resolve(value));",
        "void Result.Try(() => 1, async () => 'offline');",
        "Option.Some(1).map(Option.Some(1).unwrap);",
        "Result.Zip(() => Result.Ok(1));",
        "const task: () => { then?: PromiseLike<number>['then'] } = () => Promise.resolve(1);",
        "void Result.Try(task);",
      ].join("\n"),
    );
    const rejected = Bun.spawnSync(
      [
        process.execPath,
        join(root, "node_modules", "typescript", "bin", "tsc"),
        "--noEmit",
        "-p",
        join(consumer, "tsconfig.json"),
        "--pretty",
        "false",
      ],
      { cwd: consumer, stdout: "pipe", stderr: "pipe" },
    );
    expect(rejected.exitCode).toBe(1);
    const diagnostics = rejected.stdout.toString().split(/^contracts\.ts\(/m);
    expect(diagnostics).toHaveLength(10);
    expect(diagnostics[1]).toContain(
      "Return a Result from andThen or use andThenAsync for promises",
    );
    expect(diagnostics[2]).toContain(
      "Return a Result or a promise of a Result from andThenAsync",
    );
    expect(diagnostics[3]).toContain(
      "Type 'number' is not assignable to type 'string'",
    );
    expect(diagnostics[4]).toContain(
      "Observer callbacks must be synchronous. Use await match(...) for async work",
    );
    expect(diagnostics[5]).toContain(
      "Observer callbacks must be synchronous. Use await match(...) for async work",
    );
    expect(diagnostics[6]).toContain(
      "Return an error value directly. The error mapper must be synchronous",
    );
    expect(diagnostics[7]).toContain(
      "The 'this' types of each signature are incompatible",
    );
    expect(diagnostics[8]).toContain(
      "Zip requires a record. Use Join for arrays and tuples",
    );
    expect(diagnostics[9]).toContain(
      "Return a value or a thenable with a required then method that accepts a fulfillment callback",
    );
    const installed = join(consumer, "node_modules", "outcome-ts");
    const manifest: unknown = JSON.parse(
      readFileSync(join(installed, "package.json"), "utf8"),
    );
    expect(manifest).toMatchObject({
      name: "outcome-ts",
      type: "module",
      publishConfig: {
        registry: "https://registry.npmjs.org",
        access: "public",
      },
    });
    expect(manifest).not.toHaveProperty("private");
    expect(readdirSync(installed).sort()).toEqual([
      "LICENSE",
      "README.md",
      "index.d.ts",
      "index.mjs",
      "observer.d.ts",
      "option.d.ts",
      "option.js",
      "package.json",
      "pipe.d.ts",
      "result.d.ts",
      "result.js",
      "unwrap-error.d.ts",
      "zip-record.d.ts",
    ]);
    const names = run(
      [
        process.execPath,
        "--no-install",
        "--eval",
        'import { Result, Option, UnwrapError } from "outcome-ts"; console.log(JSON.stringify([Result.name, Option.name, UnwrapError.name, Result.Ok.name, Result.prototype.match.name, Option.Some.name, Option.prototype.match.name]));',
      ],
      consumer,
    );
    expect(JSON.parse(names)).toEqual([
      "Result",
      "Option",
      "UnwrapError",
      "Ok",
      "match",
      "Some",
      "match",
    ]);
    const releaseArchive = process.env.OUTCOME_RELEASE_ARCHIVE;
    if (releaseArchive) {
      // Publish the same archive the independent consumer installed and tested.
      copyFileSync(join(temporary, archive), releaseArchive);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
