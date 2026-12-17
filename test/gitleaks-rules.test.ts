import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  GITLEAKS_COMMIT,
  GITLEAKS_RULES,
  GITLEAKS_RULES_READ,
} from "../src/gitleaks-rules/index.js"
import { DEFAULT_REDACTION, redactString } from "../src/redaction/index.js"
import { growth } from "./timing-support.js"
import { readSource } from "./repo-source.js"

// Samples are written in pieces so that no scanner reads this file as holding a secret.
const j = (...parts: string[]): string => parts.join("")
const redact = (text: string): string => redactString(text, DEFAULT_REDACTION, () => undefined)

const SAMPLES: ReadonlyArray<readonly [rule: string, text: string, needle: string]> = [
  [
    "age-secret-key",
    j("key ", "AGE-SECRET-KEY-1", "QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L".repeat(2).slice(0, 58)),
    "QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7LQPZRY9X8GF",
  ],
  ["1password-secret-key", j("A3", "-K7M2Q9-X4R8T1B6C3D-5F7G9-H2J4K-L6M8N"), "X4R8T1B6C3D"],
  [
    "adafruit-api-key",
    j("adafruit", "_key = ", "q8w7e6r5t4y3u2i1o0p9a8s7d6f5g4h3"),
    "q8w7e6r5t4y3u2i1o0p9a8s7d6f5g4h3",
  ],
  [
    "airtable-personnal-access-token",
    j("airtable ", "pat", "AbCdEfGhIjKlMn", ".", "0123456789abcdef".repeat(4)),
    "0123456789abcdef0123456789abcdef",
  ],
  ["alibaba-access-key-id", j("LTAI", "5tAbCdEfGhIjKlMnOpQr"), "AbCdEfGhIjKlMnOpQr"],
  [
    "pypi-upload-token",
    j("pypi-", "AgEIcHlwaS5vcmc", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4Y5"),
    "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2",
  ],
  [
    "algolia-api-key",
    j("algolia", ": ", "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"),
    "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6",
  ],
]

describe("the converted gitleaks rules", () => {
  it.each(SAMPLES)("hide %s", (_rule, text, needle) => {
    expect(redact(`failed with ${text} here`)).not.toContain(needle)
  })
  it("keeps the count the file states: rules read, converted and left out", () => {
    const file = readSource("src/gitleaks-rules/gitleaks-rules.generated.ts")
    const header = /\/\/ (\d+) rules read, (\d+) converted, (\d+) left out/.exec(file)
    expect(header).not.toBeNull()
    const [, read, converted, left] = (header as RegExpExecArray).map(Number) as [
      number,
      number,
      number,
      number,
    ]
    expect(read).toBe(GITLEAKS_RULES_READ)
    expect(converted).toBe(GITLEAKS_RULES.length)
    expect(read - converted).toBe(left)
    expect((file.match(/^\/\/ {3}[\w-]+: /gm) ?? []).length).toBe(left)
    expect(GITLEAKS_COMMIT).toMatch(/^[0-9a-f]{40}$/)
    expect(new Set(GITLEAKS_RULES.map((r) => r.id)).size).toBe(GITLEAKS_RULES.length)
  })
  it("are described with the same counts in PRIVACY.md and CER.md", () => {
    const counts = `${GITLEAKS_RULES.length} of ${GITLEAKS_RULES_READ}`
    for (const doc of ["../PRIVACY.md", "../CER.md"])
      expect(readFileSync(new URL(doc, import.meta.url), "utf8")).toContain(counts)
  })
  it("carry the licence notice of their source", () => {
    const notice = readFileSync(new URL("../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8")
    expect(notice).toContain("MIT License")
    expect(notice).toContain(GITLEAKS_COMMIT)
  })
  it("compile in this runtime, each with a keyword to gate it", () => {
    for (const rule of GITLEAKS_RULES) {
      expect(rule.keywords.length, rule.id).toBeGreaterThan(0)
      const source =
        rule.names === undefined
          ? (rule.source as string)
          : `(?:${rule.names})(${rule.value as string})`
      expect(() => new RegExp(source, `${rule.flags}dg`), rule.id).not.toThrow()
    }
  })
})

/** The best of three timings, in milliseconds. */
function best(text: string): number {
  let fastest = Infinity
  for (let run = 0; run < 9; run++) {
    const start = performance.now()
    redact(text)
    fastest = Math.min(fastest, performance.now() - start)
  }
  return fastest
}

// Text that gives a backtracking engine the most to retry: every rule's keyword repeated, long runs of the
// characters a value is made of, and the separators the keyword rules read between a name and a value.
const KEYWORDS = Array.from(new Set(GITLEAKS_RULES.flatMap((r) => r.keywords))).slice(0, 40)
const CORPORA: ReadonlyArray<readonly [string, (size: number) => string]> = [
  ["every keyword in turn", (n) => `${KEYWORDS.join(" ")} `.repeat(Math.ceil(n / 300)).slice(0, n)],
  ["one keyword and separators", (n) => "token = '".repeat(Math.ceil(n / 9)).slice(0, n)],
  ["a long run of one letter", (n) => "a".repeat(n)],
  ["a long run of hyphens", (n) => "-".repeat(n)],
  ["a long run of digits and dots", (n) => "1.".repeat(n / 2)],
  ["a keyword then a very long value", (n) => `adafruit = ${"a1".repeat(n / 2)}`],
  ["escaped separators", (n) => 'key\\":\\"'.repeat(Math.ceil(n / 9)).slice(0, n)],
]

describe("reading text with the converted rules costs time in line with its length", () => {
  it.each(CORPORA)("%s", (_label, build) => {
    const small = build(8_000)
    const large = build(64_000)
    // Quadratic work would cost about eight times; four and a half leaves room for noise.
    expect(
      growth(
        () => void redact(small),
        () => void redact(large),
        8,
        15,
      ),
    ).toBeLessThan(4.5)
    expect(best(large)).toBeLessThan(4_000)
  })
})
