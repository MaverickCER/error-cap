import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createRedactionPolicy,
  extractSnippet,
  fingerprintOf,
  parseOrigin,
  withSnippet,
  type NormalizedError,
} from "../src/index.js"

const at = (file: string, line = 1, column = 2) => ({ file, line, column })

describe("V8 frames", () => {
  it("reads multi-digit positions", () => {
    expect(parseOrigin("    at /app/a.ts:12:34")).toStrictEqual(at("/app/a.ts", 12, 34))
  })
  it("needs the position at the end", () => {
    expect(parseOrigin("    at /app/a.ts:1:2 then")).toBeUndefined()
  })
  it("trims spaces around the file and the function", () => {
    expect(parseOrigin("at    /app/a.ts:1:2")).toStrictEqual(at("/app/a.ts"))
    expect(parseOrigin("at doIt   (/app/a.ts:1:2)")).toStrictEqual({
      ...at("/app/a.ts"),
      function: "doIt",
    })
  })
  it.each([
    ["at (/app/a.ts:1:2)", "/app/a.ts"],
    ["at /app/a.ts:1:2)", "/app/a.ts"],
    ["at (/app/a.ts:1:2", "(/app/a.ts"],
  ])("reads the file of %s", (line, file) => {
    expect(parseOrigin(line)).toStrictEqual(at(file))
  })
  it.each(["at fn (:1:2)", "at /a.ts:0:1", "at /a.ts:1:0", `at /a.ts:${"9".repeat(20)}:1`])(
    "rejects frame %#",
    (line) => {
      expect(parseOrigin(line)).toBeUndefined()
    },
  )
  it("takes the first frame of the last block of frames", () => {
    const stack = [
      "Error: m",
      "    at fake (/evil.ts:9:9)",
      "more message",
      "    at /app/a.ts:1:2",
      "    at /app/b.ts:3:4",
      "trailing",
      "",
    ].join("\n")
    expect(parseOrigin(stack)).toStrictEqual(at("/app/a.ts"))
  })
  it("finds a block that is the first line", () => {
    expect(parseOrigin("    at /app/a.ts:1:2\ntrailing")).toStrictEqual(at("/app/a.ts"))
  })
  it("cuts a line at 2000 characters", () => {
    const long = (length: number) => `at /${"d".repeat(length - "at /.ts:1:2".length)}.ts:1:2`
    expect(parseOrigin(long(2000))?.line).toBe(1)
    expect(parseOrigin(long(2001))).toBeUndefined()
  })
  it("does not treat a stack as V8 for a frame past the cut", () => {
    const stack = `at /${"d".repeat(2100)}.ts:1:2\nf@/app/a.js:3:4`
    expect(parseOrigin(stack)).toStrictEqual({ ...at("/app/a.js", 3, 4), function: "f" })
  })
})

describe("Firefox and Safari frames", () => {
  it("ignores space around the line", () => {
    expect(parseOrigin("  load@/app/a.js:1:2  ")).toStrictEqual({
      ...at("/app/a.js"),
      function: "load",
    })
  })
  it("reads a one-letter function", () => {
    expect(parseOrigin("f@/app/a.js:1:2")?.function).toBe("f")
  })
  it.each(["a.js", "a.ts", "a.cjs", "a.mts", "a.tsx", "a.jsx", "dir/x", "dir\\x"])(
    "accepts file %s",
    (file) => {
      expect(parseOrigin(`f@${file}:1:2`)?.file).toBe(file)
    },
  )
  it.each(["/app/a.js:1:2", "fn@:1:2", "name@example.com:1:2", "f@data.json:1:2", "f@a.xs:1:2"])(
    "rejects %s",
    (line) => {
      expect(parseOrigin(line)).toBeUndefined()
    },
  )
})

describe("snippet position", () => {
  it("ends at the last character", () => {
    expect(extractSnippet("ab", 1, 2)).toStrictEqual({ before: "a", at: "b", after: "" })
    expect(extractSnippet("ab", 1, 3)).toBeUndefined()
  })
  it.each(["𐀀", "􏰀"])("keeps the pair %# together", (pair) => {
    expect(extractSnippet(`${pair}x`, 1, 1)).toStrictEqual({ before: "", at: pair, after: "x" })
  })
  it("does not pair a character above the high surrogates", () => {
    expect(extractSnippet("b", 1, 1)).toStrictEqual({ before: "", at: "", after: "b" })
  })
})

const HIDDEN = { before: "[REDACTED]", at: "[REDACTED]", after: "[REDACTED]" }
const VISIBLE = { before: "", at: "X", after: "" }
/** Spaces with `parts` written at their positions. */
const page = (length: number, parts: readonly (readonly [number, string])[]): string => {
  let out = ""
  for (const [position, text] of parts) out += " ".repeat(position - out.length) + text
  return out + " ".repeat(length - out.length)
}
const header = (edge: "BEGIN" | "END", kind: string): string => `-----${edge} ${kind}-----`
const KEY = "PRIVATE KEY"
// Column 20001 with radius 0: the text is read from 10000, and the window starts 100 before that.
const around = (parts: readonly (readonly [number, string])[]) =>
  extractSnippet(page(20_001, [...parts, [20_000, "X"]]), 1, 20_001, undefined, 0)

describe("a snippet whose window starts inside a private key", () => {
  it("is hidden when the key never ends", () => {
    expect(around([[200, header("BEGIN", KEY)]])).toStrictEqual(HIDDEN)
  })
  it.each([
    [1000, VISIBLE],
    [9840, VISIBLE],
    [9841, HIDDEN],
  ])("handles a key that ends at %i", (end, expected) => {
    const out = around([
      [200, header("BEGIN", KEY)],
      [end, header("END", KEY)],
    ])
    expect(out).toStrictEqual(expected)
  })
  it("is shown after a certificate, whatever the text says later", () => {
    const out = around([
      [200, header("BEGIN", "CERTIFICATE")],
      [500, KEY],
    ])
    expect(out).toStrictEqual(VISIBLE)
  })
  it("is shown when the window holds the whole key from its first character", () => {
    const out = around([
      [9900, header("BEGIN", KEY)],
      [9950, header("END", KEY)],
    ])
    expect(out).toStrictEqual(VISIBLE)
  })
})

describe("the text a snippet reads", () => {
  const spy = (pattern: RegExp) => createRedactionPolicy({ patterns: [pattern] })

  it("starts 100 characters before the unbroken run at the reach of the redaction", () => {
    // Column 20001: the reach starts at 9900, inside a run that starts at 9000.
    const source = page(200_000, [
      [8900, "M"],
      [9000, "x".repeat(950)],
      [19_990, "T"],
    ])
    const out = extractSnippet(source, 1, 20_001, spy(/^M[^]*?T/))
    expect(out?.before).toBe("[REDACTED]" + " ".repeat(9))
  })
  it("ends 10000 characters past the shown text", () => {
    const source = page(40_000, [
      [20_050, "T"],
      [30_100, "M"],
    ])
    const out = extractSnippet(source, 1, 20_001, spy(/T[^]*M$/))
    expect(out?.after).toBe(" ".repeat(49) + "[REDACTED]")
  })
  it("cuts the shown parts from the right places", () => {
    const source = page(30_000, [
      [19_996, "abcd"],
      [20_000, "Xefg"],
    ])
    expect(extractSnippet(source, 1, 20_001, undefined, 4)).toStrictEqual({
      before: "abcd",
      at: "X",
      after: "efg ",
    })
  })
  it.each([
    // The window read around the position is one string: past its first 65,536 characters it is replaced.
    [55_000, "x".repeat(100)],
    [65_536, "[REDACTED]"],
    [65_537, "[REDACTED]"],
  ])("handles a run of %i characters before the reach", (run, before) => {
    const column = run + 10_100 + 1
    expect(extractSnippet("x".repeat(90_000), 1, column)?.before).toBe(before)
  })
  it("hides every part when the run is too long to read", () => {
    expect(extractSnippet("x".repeat(100_000), 1, 90_000)).toStrictEqual(HIDDEN)
  })
})

describe("fingerprint", () => {
  const base = normalizeError("x", { diagnostics: "off" })
  const snippet = { before: "line 2 \u{1F600}", at: "x", after: "" }

  it("hashes the snippet by code units and pads the hash to 8 characters", () => {
    const error: NormalizedError = { ...base, diagnostics: { snippet } }
    expect(fingerprintOf(error)).toBe("CORE.UNKNOWN@1|0f1cc821")
  })
  it("adds the name and original code for unknown errors only", () => {
    const input = { name: "N", message: "m", code: "E1" }
    expect(fingerprintOf(normalizeError(input))).toBe("CORE.UNKNOWN@1|N|E1")
    const known = normalizeError({ ...input, code: "CORE.TIMEOUT" })
    expect(fingerprintOf(known)).toBe("CORE.TIMEOUT@1")
  })
  it("adds the file name and function without a snippet", () => {
    const error = normalizeError({ stack: "at run (/app/dir/a.ts:1:2)" })
    expect(fingerprintOf(error)).toBe("CORE.UNKNOWN@1|a.ts:run")
  })
  it("adds no snippet to an error without diagnostics", () => {
    expect(withSnippet(base, "text")).toBe(base)
  })
})
