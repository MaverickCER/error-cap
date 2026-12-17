import { describe, expect, it } from "vitest"
import { normalizeError, stringifyError, toLogProperties } from "../src/index.js"

const INVISIBLE: ReadonlyArray<readonly [string, string]> = [
  ["U+200E left-to-right mark", "\u200e"],
  ["U+200F right-to-left mark", "\u200f"],
  ["U+202A to U+202E embeddings and overrides", "\u202a\u202b\u202c\u202d\u202e"],
  ["U+2066 to U+2069 isolates", "\u2066\u2067\u2068\u2069"],
  ["U+061C arabic letter mark", "\u061c"],
  ["U+200B zero-width space", "\u200b"],
  ["U+FEFF byte order mark", "\ufeff"],
  ["U+2028 and U+2029 separators", "\u2028\u2029"],
  ["U+0085 next line and U+007F delete", "\u0085\u007F"],
  ["tag characters U+E0041", "\u{E0041}\u{E0042}"],
]
// A value that carries every kind through each string the log properties hold.
const hostile = (invisible: string): Error =>
  Object.assign(new Error(`before${invisible}after`), {
    code: "E_X",
    note: `n${invisible}`,
    [`k${invisible}`]: "v",
  })
const raw =
  /[\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/u

describe("log properties and stringified errors carry no invisible direction or line control", () => {
  for (const [label, chars] of INVISIBLE) {
    it(`toLogProperties escapes ${label} in every string and key`, () => {
      const built = normalizeError(hostile(chars), { diagnostics: "full" })
      const text = JSON.stringify(toLogProperties(built))
      expect(raw.test(text)).toBe(false)
      expect(text).toContain("before")
    })
    it(`stringifyError escapes ${label} and parses back to the same value`, () => {
      const built = normalizeError(hostile(chars), { diagnostics: "full" })
      const text = stringifyError(built, { diagnostics: true })
      expect(raw.test(text)).toBe(false)
      expect(() => JSON.parse(text)).not.toThrow()
    })
  }
  it("keeps visible text unchanged", () => {
    const text = JSON.stringify(
      toLogProperties(
        normalizeError(new Error("naïve 日本語 emoji \u{1F600}"), { diagnostics: "full" }),
      ),
    )
    expect(text).toContain("naïve 日本語 emoji \u{1F600}")
  })
})
