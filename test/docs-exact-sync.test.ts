import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import { syncDocs, type DocsOptions } from "../src/docs/index.js"
import { runCli } from "../src/docs/run.js"
import { tempDir } from "./temp-dir.js"

const make = (code: string) =>
  defineError({
    namespace: "SY",
    code,
    category: "timeout",
    publicMessage: `${code} msg.`,
    alias: `s/${code.toLowerCase()}`,
    troubleshooting: null,
  })
const a = make("A")
const b = make("B")
const lineA = "@error s/a - A msg. [error-cap: id=sy.a; level=warning; next=none]"

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** Files are named from the project root. `lib` is left out to keep each program small. */
function project(files: Record<string, string>, include = ["src"]): string {
  const dir = tempDir("ecexact-")
  made.push(dir)
  mkdirSync(join(dir, "src"))
  mkdirSync(join(dir, "node_modules"))
  symlinkSync(
    join(process.cwd(), "node_modules", "typescript"),
    join(dir, "node_modules", "typescript"),
    "junction",
  )
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, noLib: true, types: [], noEmit: true },
      include,
    }),
  )
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  return dir
}

const types = `export interface F<C> { readonly code: C; readonly retryable: boolean }\n`
const source = (body: string): Record<string, string> => ({ "src/a.ts": `${types}${body}` })
const read = (dir: string): string => readFileSync(join(dir, "src/a.ts"), "utf8")
const run = (dir: string, more: Partial<DocsOptions> = {}) =>
  syncDocs({
    project: join(dir, "tsconfig.json"),
    definitions: [a, b],
    mode: "check",
    ...more,
  })

describe("targets", () => {
  it("counts an overloaded function once", () => {
    const dir = project(
      source(
        `export function f(x: string): F<"s/a">\nexport function f(x: number): F<"s/a">\nexport function f(x: unknown): any { return x }\n`,
      ),
    )
    const result = run(dir)
    expect(result.functions).toBe(1)
    expect(result.undocumented).toEqual([{ file: expect.stringMatching(/a\.ts$/), name: "f" }])
  })

  it("skips what is not an exported named function or variable", () => {
    const dir = project(
      source(
        `declare function hidden(): F<"s/a">
export default function (): F<"s/a"> { return hidden() }
export const [first] = [hidden]
export namespace N { export function g(): F<"s/a"> { return hidden() } }
export import alias = N.g
`,
      ),
    )
    const result = run(dir)
    expect([result.functions, result.unregistered]).toEqual([0, []])
  })

  it("documents an overload set above its first declaration", () => {
    const body = `/** First. */\nexport function f(x: string): F<"s/a">\nexport function f(x: any): any {}\n`
    const dir = project(source(body))
    run(dir, { mode: "write" })
    expect(read(dir)).toBe(
      `${types}${body.replace("/** First. */", `/**\n * First.\n * ${lineA}\n */`)}`,
    )
  })

  it("edits the doc comment nearest to the function", () => {
    const body = `/** One. */\n/** Two. */\nexport function f(): F<"s/a"> { return null! }\n`
    const dir = project(source(body))
    run(dir, { mode: "write" })
    expect(read(dir)).toBe(
      `${types}${body.replace("/** Two. */", `/**\n * Two.\n * ${lineA}\n */`)}`,
    )
  })

  it("reports a function without a comment in a file that starts and ends with one", () => {
    const text = `/** Head. */\n${types}export function f(): F<"s/a"> { return null! }\n/* end */`
    const dir = project({ "src/a.ts": text })
    const result = run(dir, { mode: "write" })
    expect(result.undocumented.map((u) => u.name)).toEqual(["f"])
    expect(result.drift).toEqual([])
    expect(read(dir)).toBe(text)
  })
})

describe("codes", () => {
  const found = (body: string) => run(project(source(body)))
  const codes = (body: string): string[] => found(body).unregistered.map((u) => u.code)
  const nested = (depth: number): string =>
    `interface Box<T> { v: T }\nexport function f(): ${"Box<".repeat(depth)}F<"s/deep">${">".repeat(depth)} { return null! }\n`

  it("follows type arguments eight deep and no further", () => {
    expect(codes(nested(8))).toEqual(["s/deep"])
    expect(codes(nested(9))).toEqual([])
  })

  it("reads only string literal codes", () => {
    expect(codes(`export function f(): F<string> | F<number> { return null! }\n`)).toEqual([])
  })

  it("needs a code and either marker, or an identity code and a category", () => {
    expect(
      codes(`export function a(): { code: "s/aud"; audience: string } { return null! }
export function b(): { retryable: boolean } { return null! }
export function c(): { identity: { name: string }; category: string } { return null! }
`),
    ).toEqual(["s/aud"])
  })

  it("lists added codes in order", () => {
    // The checker meets "s/b" first, so the union's own order is not the sorted one.
    const dir = project(
      source(
        `export function e(): F<"s/b"> { return null! }\n/** F. */\nexport function f(): F<"s/a" | "s/b"> { return null! }\n`,
      ),
    )
    expect(run(dir).drift[0]?.added).toEqual(["s/a", "s/b"])
  })

  it("visits a self-referring type once", () => {
    const dir = project(
      source(
        `interface L<T> { v: T }\ntype J = string | L<J>\nexport function f(): J { return "" }\n`,
      ),
    )
    // The project's own compiler is the one scanned with, so a counting wrapper stands in for it.
    rmSync(join(dir, "node_modules/typescript"), { recursive: true })
    mkdirSync(join(dir, "node_modules/typescript"))
    writeFileSync(
      join(dir, "node_modules/typescript/index.js"),
      `const ts = require(${JSON.stringify(join(process.cwd(), "node_modules", "typescript"))})
const count = { calls: 0 }
module.exports = { ...ts, count, createProgram(...args) {
  const program = ts.createProgram(...args)
  const checker = program.getTypeChecker()
  const inner = checker.getTypeArguments
  checker.getTypeArguments = (type) => { count.calls++; return inner(type) }
  return program
} }
`,
    )
    run(dir)
    const shim = createRequire(join(dir, "tsconfig.json"))("typescript") as {
      count: { calls: number }
    }
    expect(shim.count.calls).toBeGreaterThan(0)
    expect(shim.count.calls).toBeLessThan(5)
  })
})

describe("files", () => {
  const code = `export const x = 1\n`

  it("leaves out tests, stories and test folders only", () => {
    const dir = project(
      {
        "src/a.ts": code,
        "src/a.test.ts.more.ts": code,
        "src/mytest/b.ts": code,
        "src/c.test.mts": code,
        "src/d.test.cts": code,
        "src/e.stories.tsx": code,
        "src/f.contracts.test.ts": code,
        "test/g.ts": code,
      },
      ["src", "test"],
    )
    expect(run(dir).files).toBe(3)
  })

  it("leaves out declaration files, outside files and root node_modules", () => {
    const dir = project({
      "src/a.ts": `export * from "../node_modules/dep"\nexport * from "./t"\n`,
      "src/t.d.ts": code,
      "node_modules/dep.ts": code,
    })
    expect(run(dir).files).toBe(1)
  })
})

describe("results", () => {
  const stale = `/**\n * ${lineA}\n * @error s/b - gone\n */\nexport function f(): F<"s/a"> { return null! }\n`

  it("is not ok with drift alone, and lists it", () => {
    const dir = project(source(`/** F. */\nexport function f(): F<"s/a"> { return null! }\n`))
    const result = run(dir)
    expect(result.ok).toBe(false)
    expect(result.drift).toEqual([
      { file: expect.stringMatching(/a\.ts$/), name: "f", added: ["s/a"], annotated: [] },
    ])
  })

  it("does not prune in check mode", () => {
    const dir = project(source(stale))
    const result = run(dir, { prune: true })
    expect([result.drift, result.ok]).toEqual([[], false])
  })

  it("is not ok for the run that prunes, and ok afterwards", () => {
    const dir = project(source(stale))
    expect(run(dir, { mode: "write", prune: true }).ok).toBe(false)
    expect(run(dir, { prune: true }).ok).toBe(true)
  })
})

describe("tsconfig errors", () => {
  const failure = (config: string): string => {
    const dir = project({})
    writeFileSync(join(dir, "tsconfig.json"), config)
    try {
      run(dir)
    } catch (error) {
      return error instanceof Error ? error.message : ""
    }
    return "no error"
  }

  it("throws the parser's message", () => {
    expect(failure("{ nope")).toBe("'}' expected.")
  })

  it("joins several messages with a newline", () => {
    expect(failure(`{ "compilerOptions": { "one": 1, "two": 2 }, "files": ["x.ts"] }`)).toBe(
      "Unknown compiler option 'one'.\nUnknown compiler option 'two'.",
    )
  })
})

describe("command output", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.doUnmock("../src/docs/index.js")
    vi.resetModules()
  })
  const capture = () => ({
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
  })
  const usage = [
    "Usage: error-cap docs --project <tsconfig.json> --definitions <module.mjs> (--check | --write) [--prune]",
    "       error-cap report --definitions <module.mjs> --out <dir> (--check | --write) [--name <package>] [--base-url <url>]",
  ].join("\n")
  const needs = "error-cap docs needs --definitions <module> and one of --check or --write."

  it("prints only the usage for another command", async () => {
    const out = capture()
    expect(await runCli(["nope", "--definitions", "x.mjs", "--check"])).toBe(2)
    expect(out.log.mock.calls).toEqual([[usage]])
    expect(out.error).not.toHaveBeenCalled()
  })

  it.each([
    ["no definitions", ["docs", "--check"]],
    ["no mode", ["docs", "--definitions", "x.mjs"]],
  ])("says what is missing with %s", async (_name, args) => {
    const out = capture()
    expect(await runCli(args)).toBe(2)
    expect(out.error.mock.calls).toEqual([[needs]])
  })

  it("says why a module without an array cannot be used", async () => {
    const dir = project({ "defs.mjs": "export const definitions = 5\n" })
    const path = join(dir, "defs.mjs")
    const out = capture()
    expect(await runCli(["docs", "--definitions", path, "--check"])).toBe(2)
    expect(out.error.mock.calls).toEqual([
      [
        `Cannot use the definitions module ${path}. TypeError: It must export \`definitions\` (or a default export): an array of definitions or catalogs.`,
      ],
    ])
  })

  it("prints drift paths from a working directory written with backslashes", async () => {
    const dir = project({
      ...source(`/** F. */\nexport function f(): F<"s/a"> { return null! }\n`),
      "defs.mjs": "export default []\n",
    })
    vi.spyOn(process, "cwd").mockReturnValue(dir.replaceAll("/", "\\"))
    const out = capture()
    const sync = vi.fn(() => ({
      files: 1,
      functions: 1,
      undocumented: [],
      unregistered: [],
      stale: [],
      drift: [
        { file: `${dir.replaceAll("\\", "/")}/src/a.ts`, name: "f", added: ["s/a"], annotated: [] },
      ],
      written: [],
      ok: false,
    }))
    vi.resetModules()
    vi.doMock("../src/docs/index.js", () => ({ syncDocs: sync }))
    const mocked = await import("../src/docs/run.js")
    expect(await mocked.runCli(["docs", "--definitions", join(dir, "defs.mjs"), "--check"])).toBe(1)
    expect(out.log.mock.calls).toEqual([["1 functions in 1 files."], ["drift: src/a.ts f +1 ~0"]])
  })

  it.each([
    [["--check"], "check", false],
    [["--write", "--prune"], "write", true],
  ])("passes %j to the sync", async (flags, mode, prune) => {
    const dir = project({ "defs.mjs": "export default []\n" })
    capture()
    const sync = vi.fn(() => ({
      files: 0,
      functions: 0,
      undocumented: [],
      unregistered: [],
      stale: [],
      drift: [],
      written: [],
      ok: true,
    }))
    vi.resetModules()
    vi.doMock("../src/docs/index.js", () => ({ syncDocs: sync }))
    const mocked = await import("../src/docs/run.js")
    expect(await mocked.runCli(["docs", "--definitions", join(dir, "defs.mjs"), ...flags])).toBe(0)
    expect(sync.mock.calls).toEqual([[{ project: "tsconfig.json", definitions: [], mode, prune }]])
  })
})
