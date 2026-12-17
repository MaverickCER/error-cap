import { readFileSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import { syncDocs, updateComment } from "../src/docs/index.js"
import { tempDir } from "./temp-dir.js"

const invalid = defineError({
  namespace: "RESULT",
  code: "INVALID_INPUT",
  category: "validation",
  publicMessage: "An argument is not valid.",
  alias: "result/invalid-input",
  troubleshooting: { text: "Fix the value.", action: "fix-input" },
})
const timeout = defineError({
  namespace: "RESULT",
  code: "TIMEOUT",
  category: "timeout",
  publicMessage: "It took too long.",
  alias: "result/timeout",
  troubleshooting: { text: "Try later.", action: "retry-later" },
})

function project(files: Record<string, string>): string {
  const dir = tempDir("ecdocs-")
  mkdirSync(join(dir, "src"))
  // A link, not a copy: copying the compiler per project is slow enough to time out on a busy machine.
  mkdirSync(join(dir, "node_modules"))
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

const types = `
export interface ResultError<C extends string = string> { readonly code: C; readonly retryable: boolean; readonly message: string }
export type Result<T, E extends ResultError = ResultError> = readonly [data: T, error: undefined] | readonly [data: undefined, error: E]
export type InvalidInput = ResultError<"result/invalid-input">
export type Timeout = ResultError<"result/timeout">
export type Mystery = ResultError<"result/mystery">
`

describe("updateComment", () => {
  const find = (c: string) =>
    c === "result/invalid-input" ? invalid : c === "result/timeout" ? timeout : undefined
  it("marks existing lines, keeps the author's words, adds missing codes and is idempotent", () => {
    const c =
      "/**\n * Does it.\n * @param x - A thing.\n * @returns The thing.\n * @error result/invalid-input - `x` is wrong.\n */"
    const a = updateComment(c, ["result/invalid-input", "result/timeout"], find, false)
    expect(a.text).toContain(
      "@error result/invalid-input - `x` is wrong. [error-cap: id=result.invalid_input; level=info; next=fix-input]",
    )
    expect(a.text).toContain(
      "@error result/timeout - It took too long. [error-cap: id=result.timeout; level=warning; next=retry-later]",
    )
    expect(a.added).toEqual(["result/timeout"])
    const b = updateComment(a.text, ["result/invalid-input", "result/timeout"], find, false)
    expect(b.text).toBe(a.text)
    expect(b.added).toEqual([])
  })
  it("handles multi-line tags, stale tags, and a comment with no error tags", () => {
    const multi =
      "/**\n * Does it.\n * @error result/invalid-input - first line\n *   second line\n * @remarks Fine.\n */"
    const r = updateComment(multi, ["result/invalid-input"], find, false)
    expect(r.text).toContain("second line [error-cap:")
    expect(r.text).not.toContain("first line [error-cap:")
    const stale = updateComment(multi, [], find, false)
    expect(stale.stale).toEqual(["result/invalid-input"])
    expect(stale.text).toBe(multi)
    expect(updateComment(multi, [], find, true).text).not.toContain("result/invalid-input")
    const none = updateComment(
      "/**\n * Does it.\n * @returns Data.\n */",
      ["result/timeout"],
      find,
      false,
    )
    const one = updateComment("/** Overloaded. */", ["result/timeout"], find, false)
    expect(one.text).toBe(
      "/**\n * Overloaded.\n * @error result/timeout - It took too long. [error-cap: id=result.timeout; level=warning; next=retry-later]\n */",
    )
    expect(none.text).toMatch(/@returns Data\.\n \* @error result\/timeout/)
  })
})

describe("syncDocs", () => {
  const source = `${types}
/**
 * Reads a value.
 * @param x - A value.
 * @returns The value.
 * @error result/invalid-input - \`x\` is wrong.
 */
export function read(x: string): Result<number, InvalidInput | Timeout> { return [x.length, undefined] }

/** Overloaded. */
export function pick(a: string): Result<string, InvalidInput>
export function pick(a: number): Promise<Result<number, Timeout>>
export function pick(a: unknown): unknown { return a }

export const arrow = (): Result<void, Mystery> => [undefined, undefined]

export function plain(): number { return 1 }
`
  it("finds codes through Result, Promise and overloads; flags unregistered codes; check changes nothing", () => {
    const dir = project({ "a.ts": source })
    const before = readFileSync(join(dir, "src/a.ts"), "utf8")
    const r = syncDocs({
      project: join(dir, "tsconfig.json"),
      definitions: [invalid, timeout],
      mode: "check",
    })
    expect(r.unregistered.map((u) => u.code)).toEqual(["result/mystery"])
    expect(r.drift.find((d) => d.name === "read")?.added).toEqual(["result/timeout"])
    expect([...(r.drift.find((d) => d.name === "pick")?.added ?? [])].sort()).toEqual([
      "result/invalid-input",
      "result/timeout",
    ])
    expect(r.undocumented.map((u) => u.name)).toEqual(["arrow"])
    expect(r.ok).toBe(false)
    expect(readFileSync(join(dir, "src/a.ts"), "utf8")).toBe(before)
  })
  it("write updates comments only, then check passes when everything is registered", () => {
    const dir = project({ "a.ts": source })
    const mystery = defineError({
      namespace: "RESULT",
      code: "MYSTERY",
      category: "unknown",
      publicMessage: "Unknown.",
      alias: "result/mystery",
      troubleshooting: null,
    })
    const opts = { project: join(dir, "tsconfig.json"), definitions: [invalid, timeout, mystery] }
    const w = syncDocs({ ...opts, mode: "write" })
    expect(w.written).toHaveLength(1)
    const after = readFileSync(join(dir, "src/a.ts"), "utf8")
    expect(after).toContain("`x` is wrong. [error-cap: id=result.invalid_input")
    expect(after).toContain("@error result/timeout - It took too long.")
    expect(after.replace(/ \* @error[^\n]*\n/g, "").replace(/\[error-cap:[^\]]*\]/g, "")).toContain(
      "export function plain(): number { return 1 }",
    )
    const again = syncDocs({ ...opts, mode: "check" })
    expect(again.drift).toEqual([])
    expect(syncDocs({ ...opts, mode: "write" }).written).toEqual([])
  })
  it("reports stale tags without removing them, and prunes only on request", () => {
    const dir = project({
      "a.ts": `${types}\n/**\n * x\n * @error result/timeout - gone\n */\nexport function f(): Result<void, InvalidInput> { return [undefined, undefined] }\n`,
    })
    const opts = { project: join(dir, "tsconfig.json"), definitions: [invalid, timeout] }
    expect(syncDocs({ ...opts, mode: "write" }).stale.map((s) => s.code)).toEqual([
      "result/timeout",
    ])
    expect(readFileSync(join(dir, "src/a.ts"), "utf8")).toContain("@error result/timeout - gone")
    syncDocs({ ...opts, mode: "write", prune: true })
    expect(readFileSync(join(dir, "src/a.ts"), "utf8")).not.toContain("result/timeout - gone")
  })
  it("understands error-cap's own typed errors", () => {
    const own = `export interface E<C extends string> { readonly identity: { readonly code: C }; readonly category: string }
/** Runs. */
export function run(): Promise<readonly [undefined, E<"RESULT.INVALID_INPUT">] | readonly [number, undefined]> { return Promise.reject() }`
    const dir = project({ "a.ts": own })
    const r = syncDocs({
      project: join(dir, "tsconfig.json"),
      definitions: [invalid],
      mode: "write",
    })
    expect(r.drift[0]?.added).toEqual(["RESULT.INVALID_INPUT"])
  })
})

describe("runCli", () => {
  it("prints usage and exits 2 for an unknown command, 0 for --help", async () => {
    const { runCli } = await import("../src/docs/run.js")
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    expect(await runCli(["nope"])).toBe(2)
    expect(await runCli(["docs", "--help"])).toBe(0)
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Usage: error-cap docs"))
    log.mockRestore()
  })

  it("needs --definitions and a mode", async () => {
    const { runCli } = await import("../src/docs/run.js")
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined)
    expect(await runCli(["docs", "--check"])).toBe(2)
    expect(await runCli(["docs", "--definitions", "x.mjs"])).toBe(2)
    err.mockRestore()
  })

  it("checks a project and reports drift with exit 1", async () => {
    const { runCli } = await import("../src/docs/run.js")
    const dir = project({
      "a.ts": `${types}\n/** Reads. */\nexport function read(x: string): Result<number, InvalidInput> { return [x.length, undefined] }\n`,
    })
    const defs = join(dir, "defs.mjs")
    writeFileSync(defs, "export const definitions = []\n")
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const code = await runCli([
      "docs",
      "--project",
      join(dir, "tsconfig.json"),
      "--definitions",
      defs,
      "--check",
    ])
    expect(code).toBe(1)
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/unregistered/))
    log.mockRestore()
  })

  it("rejects a definitions module without exports", async () => {
    const { runCli } = await import("../src/docs/run.js")
    const dir = project({ "a.ts": `${types}\n` })
    const defs = join(dir, "empty.mjs")
    writeFileSync(defs, "export const other = 1\n")
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined)
    expect(
      await runCli([
        "docs",
        "--project",
        join(dir, "tsconfig.json"),
        "--definitions",
        defs,
        "--check",
      ]),
    ).toBe(2)
    err.mockRestore()
  })
})
