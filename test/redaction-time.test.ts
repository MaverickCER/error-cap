import { describe, expect, it } from "vitest"
import { normalizeError } from "../src/index.js"
import { DEFAULT_REDACTION, redactString } from "../src/redaction/index.js"
import { growth } from "./timing-support.js"

const redact = (text: string): string => redactString(text, DEFAULT_REDACTION, () => undefined)
const fill = (unit: string, n: number): string =>
  unit.repeat(Math.ceil(n / unit.length)).slice(0, n)
const numbered = (n: number, make: (i: number) => string): string => {
  let out = ""
  for (let i = 0; out.length < n; i++) out += make(i)
  return out.slice(0, n)
}

// One family for each thing a rule retries from: marks, names, runs, openers, escapes and JSON.
const FAMILIES: ReadonlyArray<readonly [string, (n: number) => string]> = [
  ["separators", (n) => fill("=", n)],
  ["names and separators", (n) => fill("password=", n)],
  ["different names", (n) => numbered(n, (i) => `a${i}:\n`)],
  ["words before a separator", (n) => fill("one two three four: ", n)],
  ["a long name", (n) => `${fill("a", n - 1)}=`],
  ["closers", (n) => fill("x ))))))))))))))))))=", n)],
  ["quotes", (n) => fill(" '", n)],
  ["names and quotes", (n) => fill("password '", n)],
  ["open brackets", (n) => `password=${fill("([{", n)}`],
  ["slashes", (n) => fill("//", n)],
  ["slash words", (n) => fill("// ", n)],
  ["at signs", (n) => `//${fill("a@", n)}`],
  ["backslashes", (n) => fill("\\", n)],
  ["letters", (n) => fill("a", n)],
  ["digits and dots", (n) => fill("1.", n)],
  ["spoken words", (n) => fill("password is ", n)],
  ["token starts", (n) => fill("eyJ", n)],
  ["percent escapes", (n) => fill("%41", n)],
  ["ligatures", (n) => fill("ﷺ", n)],
  ["base64 runs", (n) => fill("QUFBQUFBQUFBQUFBQUFBQUFB ", n)],
  ["a JSON list of names", (n) => `[${numbered(n - 4, (i) => `"password=${i}",`)}1]`],
  ["a JSON list of numbers", (n) => `[${fill("1,", n - 4)}1]`],
  ["deeply nested JSON", (n) => `${fill("[", n / 2)}${fill("]", n / 2)}`],
  ["nested JSON objects", (n) => `[${fill('{"a":[{"b":"c"}]},', n - 4)}1]`],
]

describe("reading costs time in line with the length of the text", () => {
  it.each(FAMILIES)("%s", { timeout: 60_000 }, (_name, build) => {
    const small = build(8_192)
    const large = build(65_536)
    // Three doublings of the text: linear work costs about the same as eight small runs, quadratic about eight
    // times that. Under 5.5 leaves room for a loaded machine and still fails a quadratic rule.
    expect(
      growth(
        () => void redact(small),
        () => void redact(large),
        8,
        15,
      ),
    ).toBeLessThan(5.5)
  })
})

describe("the worst error", () => {
  it.each(FAMILIES)("%s takes under a second", { timeout: 60_000 }, (_name, build) => {
    // More than the 262,144 characters one error reads, over many strings.
    const thrown = new AggregateError(
      Array.from({ length: 8 }, () => new Error(build(65_536))),
      build(65_536),
    )
    let fastest = Infinity
    // The first run under the bound ends it, so a busy machine gets three tries.
    for (let run = 0; run < 3 && !(fastest < 1_000); run++) {
      const start = performance.now()
      normalizeError(thrown, { diagnostics: "full" })
      fastest = Math.min(fastest, performance.now() - start)
    }
    expect(fastest).toBeLessThan(1_000)
  })
})
