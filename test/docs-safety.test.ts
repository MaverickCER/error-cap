import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import ts from "typescript"
import { afterAll, afterEach, describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import { syncDocs, updateComment, type DocsOptions } from "../src/docs/index.js"
import { runCli } from "../src/docs/run.js"
import { tempDir } from "./temp-dir.js"

const make = (code: string, alias: string, extra: Record<string, string> = {}) =>
  defineError({
    namespace: "SAFE",
    code,
    category: "timeout",
    publicMessage: "Slow.",
    alias,
    troubleshooting: null,
    ...extra,
  })
const x = make("X", "r/x")
const y = make("Y", "r/y")
const mark = "[error-cap: id=safe.x; level=warning; next=none]"
const markY = "[error-cap: id=safe.y; level=warning; next=none]"
const find = (code: string) => (code === "r/x" ? x : code === "r/y" ? y : undefined)

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function project(files: Record<string, string | Buffer>, root = ""): string {
  const base = tempDir("ecsafe-")
  made.push(base)
  const dir = join(base, root)
  mkdirSync(join(dir, "src"), { recursive: true })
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
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, "src", name)), { recursive: true })
    writeFileSync(join(dir, "src", name), text)
  }
  return dir
}

const types = `export type R<C extends string> = { readonly code: C; readonly retryable: boolean }\n`
const fn = (comment: string, returns = `R<"r/x">`): string =>
  `${types}${comment}\nexport function f(): ${returns} { return null! }\n`

const read = (dir: string): string => readFileSync(join(dir, "src/a.ts"), "utf8")
const run = (dir: string, more: Partial<DocsOptions> = {}) =>
  syncDocs({
    project: join(dir, "tsconfig.json"),
    definitions: [x, y],
    mode: "write",
    ...more,
  })

/** The code without comments, to prove that only comment text changed and that it still parses. */
function tokens(text: string): string[] {
  const out = ts.transpileModule(text, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  })
  expect(out.diagnostics).toEqual([])
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true)
  scanner.setText(text.replace(/^\uFEFF/, ""))
  const found: string[] = []
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) found.push(scanner.getTokenText())
  return found
}

/** Writes once, proves the code is unchanged and that a second check is clean. */
function roundTrip(source: string, more: Partial<DocsOptions> = {}): string {
  const dir = project({ "a.ts": source })
  run(dir, more)
  const after = read(dir)
  expect(tokens(after)).toEqual(tokens(source))
  expect(run(dir, { ...more, mode: "check" }).drift).toEqual([])
  return after
}

describe("closing markers", () => {
  it("annotates a tag line that ends the comment, inside the comment", () => {
    const after = roundTrip(fn("/**\n * Does.\n * @error r/x - slow */"))
    expect(after).toContain(`/**\n * Does.\n * @error r/x - slow ${mark}\n */\nexport`)
  })

  it("prunes a tag line that ends the comment and keeps the closer", () => {
    const after = roundTrip(fn("/**\n * Does.\n * @error r/y - slow */"), { prune: true })
    expect(after).not.toContain("r/y")
    expect(after).toContain(" */\nexport function f()")
  })

  it("handles a tag on the opening line of a longer comment", () => {
    const comment = "/** @error r/x - slow\n *   more\n */"
    expect(updateComment(comment, ["r/x"], find, false).text).toBe(
      `/**\n * @error r/x - slow\n *   more ${mark}\n */`,
    )
  })

  it("does not treat /**/ as a doc comment", () => {
    expect(updateComment("/**/", ["r/x"], find, false)).toEqual({
      text: "/**/",
      added: [],
      annotated: [],
      stale: [],
    })
    const dir = project({ "a.ts": fn("/**/") })
    const result = run(dir)
    expect(result.undocumented.map((u) => u.name)).toEqual(["f"])
    expect(read(dir)).toBe(fn("/**/"))
  })

  it("never lets a definition's text close the comment or break the line", () => {
    const evil = make("EVIL", "r/x", { publicMessage: "a */ b\n@c **/", messageId: "m */ n" })
    for (const comment of ["/**\n * Does.\n */", "/**\n * @error r/x - mine\n */"]) {
      const after = roundTrip(fn(comment), { definitions: [evil] })
      expect(after).toContain("id=m *\\/ n;")
    }
  })

  it("keeps one annotation when the message id contains brackets", () => {
    const odd = make("ODD", "r/x", { messageId: "a]b [c]" })
    const after = roundTrip(fn("/**\n * Does.\n */"), { definitions: [odd] })
    expect(after.match(/\[error-cap:/g)).toHaveLength(1)
    const again = updateComment(
      `/**\n * @error r/x - m [error-cap: id=a]b; level=warning; next=none] [error-cap: old]\n */`,
      ["r/x"],
      () => odd,
      false,
    )
    expect(again.text).toBe(
      "/**\n * @error r/x - m [error-cap: id=a]b [c]; level=warning; next=none]\n */",
    )
  })
})

describe("line endings and encodings", () => {
  const crlf = (text: string): string => text.replaceAll("\n", "\r\n")

  it.each([
    ["a block comment", "/**\n * Does.\n * @error r/x - mine\n */"],
    ["a one-line comment", "/** Does. */"],
  ])("keeps CRLF in %s", (_name, comment) => {
    const after = roundTrip(crlf(fn(comment)))
    expect(after.match(/@error/g)).toHaveLength(1)
    expect(after).toContain(mark)
    expect(after.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/)
  })

  it("reports and prunes stale tags in CRLF files", () => {
    const source = crlf(fn(`/**\n * @error r/x - mine ${mark}\n * @error r/y - gone\n */`))
    const dir = project({ "a.ts": source })
    expect(run(dir).stale.map((s) => s.code)).toEqual(["r/y"])
    run(dir, { prune: true })
    expect(read(dir)).toBe(source.replace(" * @error r/y - gone\r\n", ""))
  })

  it("keeps a byte order mark", () => {
    const dir = project({ "a.ts": `\uFEFF${fn("/** Does. */")}` })
    expect(run(dir).written).toHaveLength(1)
    expect(read(dir).startsWith("\uFEFFexport type")).toBe(true)
  })

  it.each([
    ["UTF-16", Buffer.from(`\uFEFF${fn("/** Does. */")}`, "utf16le")],
    ["Latin-1", Buffer.from(`${fn("/** Does. */")}export const e = "\u00e9"\n`, "latin1")],
  ])("refuses to rewrite a %s file", (_name, bytes) => {
    const dir = project({ "a.ts": bytes })
    expect(() => run(dir)).toThrow(/not UTF-8/)
    expect(readFileSync(join(dir, "src/a.ts")).equals(bytes)).toBe(true)
  })
})

describe("drift only when something changes", () => {
  it.each(["/** Does. */", "/** @error r/y - gone */", "/**\n * @error r/y - gone */"])(
    "leaves %j alone without codes",
    (comment) => {
      const dir = project({ "a.ts": fn(comment, "number") })
      expect(run(dir).drift).toEqual([])
      expect(read(dir)).toBe(fn(comment, "number"))
    },
  )
})

describe("result unions", () => {
  const added = (code: string): readonly string[] | undefined => {
    const dir = project({ "a.ts": `${types}${code}\n` })
    return run(dir, { mode: "check" }).drift[0]?.added
  }
  const result = `type Result<T, E> = { ok: true; value: T } | { ok: false; error: E }`

  it.each([
    [
      "a generic alias",
      `${result}\n/** F. */\nexport declare function f(): Result<number, R<"r/x">>`,
    ],
    [
      "a generic alias widened by null",
      `${result}\n/** F. */\nexport declare function f(): Promise<Result<number, R<"r/x">> | null>`,
    ],
    [
      "another field name",
      `type Out<E> = { done: true } | { failure: E }\n/** F. */\nexport declare function f(): Out<R<"r/x">>`,
    ],
  ])("reads codes through %s", (_name, code) => {
    expect(added(code)).toEqual(["r/x"])
  })

  it("does not report a code that a filtering alias removed", () => {
    const code = `type Left<T> = Exclude<T, R<"r/y">> | null\n/** F. */\nexport declare function f(): Left<R<"r/x"> | R<"r/y">>`
    expect(added(code)).toEqual(["r/x"])
  })
})

describe("declarations", () => {
  it("edits the function's own comment when a type shares its name", () => {
    const source = `${types}/** The type. */\nexport interface f { a: 1 }\n/** The value. */\nexport const f = (): R<"r/x"> => null!\n`
    expect(roundTrip(source)).toContain("/** The type. */\nexport interface f")
  })
})

describe("project selection", () => {
  afterEach(() => {
    vi.doUnmock("node:path")
    vi.resetModules()
  })

  it("scans a project that lives under a folder named test", () => {
    const dir = project(
      { "a.ts": fn("/** Does. */"), "test/b.ts": "export {}\n", "c.test.ts": "export {}\n" },
      "test/app",
    )
    expect(run(dir).files).toBe(1)
  })

  it("scans a project that lives under a folder named node_modules", () => {
    const dir = project({ "a.ts": fn("/** Does. */") }, "node_modules/app")
    expect(run(dir).files).toBe(1)
  })

  it("accepts a root written with backslashes, as Windows gives it", async () => {
    const dir = project({ "a.ts": fn("/** Does. */") })
    vi.resetModules()
    vi.doMock("node:path", async (original) => {
      const path = await original<typeof import("node:path")>()
      return {
        ...path,
        sep: "\\",
        dirname: (p: string) => path.dirname(p).replaceAll("/", "\\"),
      }
    })
    const docs = await import("../src/docs/index.js")
    const result = docs.syncDocs({
      project: join(dir, "tsconfig.json"),
      definitions: [],
      mode: "check",
    })
    expect(result.files).toBe(1)
  })

  it("leaves a dependency under the project's node_modules alone", () => {
    const dependency = fn("/** Does. */")
    const dir = project({
      "a.ts": `export * from "./node_modules/dep.js"\n`,
      "node_modules/dep.ts": dependency,
    })
    expect(run(dir).files).toBe(1)
    expect(readFileSync(join(dir, "src/node_modules/dep.ts"), "utf8")).toBe(dependency)
  })

  it("throws for errors inside the tsconfig", () => {
    const dir = project({ "a.ts": "export {}\n" })
    writeFileSync(join(dir, "tsconfig.json"), `{ "compilerOptions": { "nope": 1 } }`)
    expect(() => run(dir)).toThrow(/nope/)
  })

  it("fails check with prune while stale tags remain", () => {
    const dir = project({
      "a.ts": fn(`/**\n * @error r/x - m ${mark}\n * @error r/y - ${markY}\n */`),
    })
    expect(run(dir, { mode: "check", prune: true }).ok).toBe(false)
    run(dir, { prune: true })
    expect(run(dir, { mode: "check", prune: true }).ok).toBe(true)
  })
})

describe("runCli with a bad definitions module", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ["is missing", undefined],
    ["throws while loading", `throw new Error("boom")\n`],
    ["does not parse", "export const =\n"],
    ["is not an array", "export const definitions = 5\n"],
    ["holds something defineError did not make", "export const definitions = [{}]\n"],
  ])("exits 2 when it %s", async (_name, body) => {
    const dir = project({ "a.ts": "export {}\n" })
    const defs = join(dir, "defs.mjs")
    if (body !== undefined) writeFileSync(defs, body)
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const args = ["docs", "--project", join(dir, "tsconfig.json"), "--definitions", defs]
    expect(await runCli([...args, "--check"])).toBe(2)
    expect(error).toHaveBeenCalledOnce()
  })
})
