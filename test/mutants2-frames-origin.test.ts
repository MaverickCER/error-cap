import { beforeEach, describe, expect, it, vi } from "vitest"
import type { NormalizedError } from "../src/types/index.js"

// The patterns are built when the module loads, so each test loads the module itself.
async function load() {
  return import("../src/origin/origin.js")
}

beforeEach(() => {
  vi.resetModules()
})

describe("the position in a frame", () => {
  it("reads lines and columns of several digits", async () => {
    const { parseOrigin } = await load()
    expect(parseOrigin("    at /src/a.js:12:34")).toEqual({
      file: "/src/a.js",
      line: 12,
      column: 34,
    })
  })

  it("has to end the frame", async () => {
    const { parseOrigin } = await load()
    expect(parseOrigin("run@/src/a.js:1:2 and more")).toBeUndefined()
  })
})

describe("the file of a Firefox or Safari frame", () => {
  it.each(["a.js", "a.ts", "a.jsx", "a.tsx", "a.cjs", "a.mts", "dir/a", "dir\\a"])(
    "accepts %j",
    async (file) => {
      const { parseOrigin } = await load()
      expect(parseOrigin(`run@${file}:1:2`)?.file).toBe(file)
    },
  )

  it.each(["example.com", "a.json"])("refuses %j", async (file) => {
    const { parseOrigin } = await load()
    expect(parseOrigin(`run@${file}:1:2`)).toBeUndefined()
  })
})

it("cuts each frame at 2000 characters", async () => {
  const { parseOrigin } = await load()
  const stack = `    at /${"x".repeat(2000)}.js:1:2\n    at /src/b.js:3:4`
  expect(parseOrigin(stack)?.file).toBe("/src/b.js")
})

describe("how far back a snippet looks for the start of a run of text", () => {
  const reach = 65_536
  const margin = 10_000

  // The position is the last character, past what one scan reads, so `before` and `at` are hidden either way.
  // Only `after` tells the two apart: empty when the run was read, hidden when it was too long to read.
  async function snippetAfterRun(length: number) {
    const { extractSnippet } = await load()
    const source = ` ${".".repeat(length + margin)}x`
    // With a radius of 0 the window opens `margin` characters before the position.
    return extractSnippet(source, 1, source.length, undefined, 0)
  }

  it("reads a run as long as the reach", async () => {
    expect((await snippetAfterRun(reach))?.after).toBe("")
  })

  it("hides the whole snippet when the run is one character longer", async () => {
    const { DEFAULT_REDACTION } = await import("../src/redaction/index.js")
    const hidden = DEFAULT_REDACTION.replacement
    expect(await snippetAfterRun(reach + 1)).toEqual({ before: hidden, at: hidden, after: hidden })
  })
})

describe("the key of an unknown error", () => {
  async function keyOf(diagnostics: Record<string, unknown>): Promise<string> {
    const { fingerprintOf } = await load()
    return fingerprintOf({
      identity: { code: "CORE.UNKNOWN", version: 1 },
      diagnostics,
    } as unknown as NormalizedError)
  }

  it("adds the error name ahead of the thrown class", async () => {
    const diagnostics = { metadata: { errorName: "TypeError" }, thrownType: "Failure" }
    expect(await keyOf(diagnostics)).toBe("CORE.UNKNOWN@1|TypeError")
  })

  it("adds the thrown class when there is no error name", async () => {
    expect(await keyOf({ thrownType: "Failure" })).toBe("CORE.UNKNOWN@1|Failure")
  })

  it("leaves out a type that does not start with a capital", async () => {
    expect(await keyOf({ thrownType: "bigInt" })).toBe("CORE.UNKNOWN@1")
  })
})
