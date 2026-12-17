import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import { syncDocs, updateComment } from "../src/docs/index.js"
import { runCli } from "../src/docs/run.js"
import { tempDir } from "./temp-dir.js"

const make = (code: string, alias: string) =>
  defineError({
    namespace: "DOC",
    code,
    category: "timeout",
    publicMessage: `${code} message.`,
    alias,
    troubleshooting: null,
  })
const a = make("A", "doc/a")
const b = make("B", "doc/b")
const find = (code: string) => (code === "doc/a" ? a : code === "doc/b" ? b : undefined)
const markA = "[error-cap: id=doc.a; level=warning; next=none]"
const markB = "[error-cap: id=doc.b; level=warning; next=none]"
const lineA = `@error doc/a - A message. ${markA}`

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function project(files: Record<string, string>): string {
  const dir = tempDir("eccov-")
  made.push(dir)
  mkdirSync(join(dir, "src"))
  mkdirSync(join(dir, "node_modules"))
  // A link, not a copy: copying the compiler per project is slow enough to time out on a busy machine.
  symlinkSync(
    join(process.cwd(), "node_modules", "typescript"),
    join(dir, "node_modules", "typescript"),
    "junction",
  )
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        noEmit: true,
        types: [],
      },
      include: ["src"],
    }),
  )
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "src", name), text)
  return dir
}

const source = (dir: string, name = "a.ts"): string => readFileSync(join(dir, "src", name), "utf8")

const types = `export interface Fail<C extends string> { readonly code: C; readonly retryable: boolean }\n`
const failing = (name: string): string =>
  `/** Does. */\nexport function ${name}(): Fail<"doc/a"> { return null! }\n`

describe("updateComment edge cases", () => {
  it("leaves comments alone when there is nothing to add", () => {
    for (const comment of ["/**/", "/**\n * Text.\n */"])
      expect(updateComment(comment, [], find, false).added).toEqual([])
    expect(updateComment("/**/", [], find, false).text).toBe("/**/")
  })

  it("expands an empty one-line comment before adding a tag", () => {
    expect(updateComment("/** */", ["doc/a"], find, false).text).toBe(`/**\n * ${lineA}\n */`)
  })

  it("never adds or marks a code that has no definition", () => {
    const comment = "/**\n * @error doc/zzz - mine\n */"
    expect(updateComment(comment, ["doc/zzz", "doc/yyy"], find, false)).toEqual({
      text: comment,
      added: [],
      annotated: [],
      stale: [],
    })
  })

  it("puts new tags after the whole of a wrapped @param entry and before the next tag", () => {
    const comment =
      "/**\n * Does.\n * @param x - first line\n *   second line\n * @remarks Fine.\n */"
    expect(updateComment(comment, ["doc/a"], find, false).text).toBe(
      `/**\n * Does.\n * @param x - first line\n *   second line\n * ${lineA}\n * @remarks Fine.\n */`,
    )
  })

  it("keeps the comment's indentation", () => {
    const comment = "/**\n   * Does.\n   */"
    expect(updateComment(comment, ["doc/a"], find, false).text).toBe(
      `/**\n   * Does.\n   * ${lineA}\n   */`,
    )
  })

  it("indents a new tag by one space in a comment without leading stars", () => {
    expect(updateComment("/**\nDoes.\n*/", ["doc/a"], find, false).text).toBe(
      `/**\nDoes.\n * ${lineA}\n*/`,
    )
  })

  it("adds the replacement tag when pruning removed the only one", () => {
    const comment = "/**\n * Does.\n * @error doc/b - old\n */"
    const r = updateComment(comment, ["doc/a"], find, true)
    expect(r.text).toBe(`/**\n * Does.\n * ${lineA}\n */`)
    expect(r.stale).toEqual(["doc/b"])
  })

  it("adds a missing tag inside the comment when the last tag group was pruned", () => {
    const comment = "/**\n * @error doc/b - kept\n *\n * @error doc/zzz - old\n */"
    const r = updateComment(comment, ["doc/b", "doc/a"], find, true)
    expect(r.text).toBe(`/**\n * @error doc/b - kept ${markB}\n *\n * ${lineA}\n */`)
  })
})

describe("syncDocs type shapes", () => {
  const added = (code: string): Record<string, string[]> => {
    const dir = project({ "a.ts": `${types}${code}` })
    const r = syncDocs({
      project: join(dir, "tsconfig.json"),
      definitions: [a, b],
      mode: "check",
    })
    return Object.fromEntries(r.drift.map((d) => [d.name, [...d.added].sort()]))
  }

  it("reads a union code, an intersection and a generic alias", () => {
    expect(
      added(`type Box<E> = { error: E }
/** U. */
export function union(): Fail<"doc/a" | "doc/b"> { return null! }
/** I. */
export function inter(): Fail<"doc/b"> & { extra: number } { return null! }
/** G. */
export function generic(): Box<Fail<"doc/a">> { return null! }
`),
    ).toEqual({
      union: ["doc/a", "doc/b"],
      inter: ["doc/b"],
      generic: ["doc/a"],
    })
  })

  it("ignores a plain string code and an identity without a category", () => {
    expect(
      added(`/**
 * S.
 */
export function loose(): Fail<string> { return null! }
/**
 * N.
 */
export function noCategory(): { identity: { code: "doc/a" } } { return null! }
/**
 * C.
 */
export function codeOnly(): { code: "doc/a" } { return null! }
`),
    ).toEqual({})
  })

  it("checks only exported, callable, named targets", () => {
    const dir = project({
      "a.ts": `${types}/** Hidden. */
function hidden(): Fail<"doc/a"> { return null! }
/** Value. */
export const value = 3
/** Pair. */
export const { left, right } = { left: (): Fail<"doc/a"> => null!, right: 1 }
/** Shown. */
export const shown = (): Fail<"doc/a"> => hidden()
`,
    })
    const r = syncDocs({ project: join(dir, "tsconfig.json"), definitions: [a], mode: "check" })
    expect(r.functions).toBe(1)
    expect(r.drift.map((d) => d.name)).toEqual(["shown"])
  })

  it("writes an indented tag above each of several functions, changing comments only", () => {
    const code = `${types}${failing("one")}export const keep = "/** not a comment */"\n${failing("two")}`
    const dir = project({ "a.ts": code })
    syncDocs({ project: join(dir, "tsconfig.json"), definitions: [a], mode: "write" })
    const block = `/**\n * Does.\n * ${lineA}\n */`
    expect(source(dir)).toBe(code.replaceAll("/** Does. */", block))
  })
})

describe("syncDocs file selection", () => {
  const files = { "a.ts": `${types}${failing("one")}`, "a.test.ts": `export {}\n` }

  it("skips test files by default and honors include", () => {
    const dir = project(files)
    const options = {
      project: join(dir, "tsconfig.json"),
      definitions: [a],
      mode: "write",
    } as const
    const none = syncDocs({ ...options, include: (f) => f.endsWith("nothing.ts") })
    expect([none.files, none.written]).toEqual([0, []])
    expect(source(dir)).toBe(files["a.ts"])
    expect(syncDocs(options).files).toBe(1)
  })

  it("throws the compiler's message for a tsconfig that is not JSON", () => {
    const dir = project({})
    writeFileSync(join(dir, "tsconfig.json"), "{ nope")
    expect(() =>
      syncDocs({ project: join(dir, "tsconfig.json"), definitions: [], mode: "check" }),
    ).toThrow(/expected/i)
  })

  it("is ok with stale tags only when pruning was requested", () => {
    const dir = project({
      "a.ts": `${types}/**\n * ${lineA}\n * @error doc/b - gone\n */\nexport function f(): Fail<"doc/a"> { return null! }\n`,
    })
    const options = { project: join(dir, "tsconfig.json"), definitions: [a, b] }
    expect(syncDocs({ ...options, mode: "check" }).ok).toBe(false)
    const written = syncDocs({ ...options, mode: "write", prune: true })
    expect(written.stale.map((s) => s.code)).toEqual(["doc/b"])
    expect(source(dir)).not.toContain("gone")
    expect(syncDocs({ ...options, mode: "check", prune: true }).ok).toBe(true)
  })
})

describe("runCli output", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  const capture = (): string[] => {
    const lines: string[] = []
    vi.spyOn(console, "log").mockImplementation((line: string) => {
      lines.push(line)
    })
    return lines
  }
  const definitions = (dir: string, body: string): string => {
    const path = join(dir, "defs.mjs")
    writeFileSync(path, body)
    return path
  }

  it("lists stale and undocumented findings, finds tsconfig.json in the working directory", async () => {
    const dir = project({
      "a.ts": `${types}/**\n * @error doc/b - gone\n */\nexport function f(): Fail<never> { return null! }\nexport function g(): Fail<"doc/a"> { return null! }\n`,
    })
    const defs = definitions(dir, "export default []\n")
    // Windows-free relative output: the CLI prints paths relative to the working directory.
    vi.spyOn(process, "cwd").mockReturnValue(dir)
    const lines = capture()
    expect(await runCli(["docs", "--definitions", defs, "--check"])).toBe(1)
    expect(lines).toContain("2 functions in 1 files.")
    expect(lines).toContain("stale: doc/b (src/a.ts f)")
    expect(lines).toContain("undocumented: src/a.ts g")
    expect(lines).toContain("unregistered: doc/a (src/a.ts g)")
  })

  it("writes, reports the file as updated, and exits 0", async () => {
    const dir = project({ "a.ts": `${types}${failing("one")}` })
    // The module must hand over definitions made by defineError in this process.
    vi.stubGlobal("errorCapTestDefinitions", [a])
    const defs = definitions(dir, "export const definitions = globalThis.errorCapTestDefinitions\n")
    const lines = capture()
    const args = ["docs", "--project", join(dir, "tsconfig.json"), "--definitions", defs]
    expect(await runCli([...args, "--write"])).toBe(0)
    expect(lines.some((l) => /^updated: .*a\.ts one \+1 ~0$/.test(l))).toBe(true)
    expect(source(dir)).toContain(lineA)
    lines.length = 0
    expect(await runCli([...args, "--check"])).toBe(0)
    expect(lines).toEqual(["1 functions in 1 files."])
  })
})

describe("error-cap entry file", () => {
  const argv = process.argv
  const exitCode = process.exitCode
  afterEach(() => {
    process.argv = argv
    process.exitCode = exitCode
    vi.doUnmock("../src/docs/run.js")
    vi.resetModules()
    vi.restoreAllMocks()
  })

  async function start(run: (args: readonly string[]) => Promise<number>): Promise<void> {
    vi.resetModules()
    vi.doMock("../src/docs/run.js", () => ({ runCli: run }))
    process.argv = ["node", "error-cap", "docs", "--check"]
    await import("../src/docs/cli.js")
    await new Promise((done) => setImmediate(done))
  }

  it("passes the command words on and sets the exit code", async () => {
    const run = vi.fn(() => Promise.resolve(7))
    await start(run)
    expect(run).toHaveBeenCalledWith(["docs", "--check"])
    expect(process.exitCode).toBe(7)
  })

  it.each([
    ["an Error", new Error("module missing"), "module missing"],
    ["another value", "plain failure", "plain failure"],
  ])("prints %s and exits 1 without a stack", async (_name, failure, text) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await start(() => Promise.reject(failure as Error))
    expect(error).toHaveBeenCalledWith(text)
    expect(process.exitCode).toBe(1)
  })
})
