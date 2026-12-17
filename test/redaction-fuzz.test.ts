import { describe, expect, it } from "vitest"
import {
  deserializeError,
  normalizeError,
  serializeError,
  stringifyError,
  toClientError,
  toLogProperties,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import { DEFAULT_REDACTION, redactString } from "../src/redaction/index.js"
import { growth } from "./timing-support.js"

// No property-test library is installed, and none is needed: a seeded generator makes every run the same.
function generator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const j = (...parts: string[]): string => parts.join("")
const SECRETS: readonly string[] = [
  j("sk_", "live_", "Zq8Wx3Vb7Nm1Lk5Jh9Gf2Ds4"),
  j("ghp_", "Zq8Wx3Vb7Nm1Lk5Jh9Gf2Ds4Aa6Pp0Oo1I"),
  j("xox", "b-1234567890-1234567890123-Zq8Wx3Vb7Nm1Lk5Jh9Gf2Ds4"),
  j("AKIA", "ZQ8WX3VB7NM1LK5J"),
  "jane.roe@example.org",
  "4111 1111 1111 1111",
]
const needleOf = (secret: string): string =>
  secret.startsWith("password=") ? "Zq8Wx3Vb7Nm1" : secret.slice(-12)

const ALPHABET = [
  "a",
  "B",
  "7",
  " ",
  "\n",
  "\t",
  "_",
  "-",
  ".",
  "/",
  "=",
  ":",
  '"',
  "'",
  "\\",
  "%",
  "&",
  "#",
  ";",
  "@",
  "(",
  ")",
  "​",
  " ",
  "а",
  "Ａ",
  "\u{1f600}",
  "\ud800",
  "\udfff",
  "\u0000",
]
function noise(next: () => number, length: number): string {
  let out = ""
  for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(next() * ALPHABET.length)] as string
  return out
}

function allOutputs(message: string): string[] {
  const built = normalizeError(new Error(message), { diagnostics: "full" })
  return [
    JSON.stringify(built),
    JSON.stringify(serializeError(built, { diagnostics: true })),
    stringifyError(built, { diagnostics: true }),
    JSON.stringify(toClientError(built)),
    JSON.stringify(toLogProperties(built)),
    JSON.stringify(toProblemDetails(built, { status: 500 })),
    JSON.stringify(toHttpResponse(built, { status: 500 })),
  ]
}

describe("random text around a secret", () => {
  it("never throws and never lets the secret through, in 300 seeded cases", () => {
    const next = generator(20261215)
    for (let i = 0; i < 300; i++) {
      const secret = SECRETS[Math.floor(next() * SECRETS.length)] as string
      const text = `${noise(next, Math.floor(next() * 40))}${secret}${noise(next, Math.floor(next() * 40))}`
      let results: string[] = []
      expect(() => (results = allOutputs(text)), JSON.stringify(text)).not.toThrow()
      // Noise glued to the secret can change what it is (a word character before an email, say), so the
      // check applies where the secret is set apart or carries its own prefix.
      const prefixed = /^(?:sk_|ghp_|xox|AKIA)/.test(secret)
      if (prefixed)
        for (const out of results) expect(out, JSON.stringify(text)).not.toContain(needleOf(secret))
    }
  })
  it("redacts every secret with a space on each side, in 100 seeded cases", () => {
    const next = generator(7)
    for (let i = 0; i < 100; i++) {
      const secret = SECRETS[Math.floor(next() * SECRETS.length)] as string
      const out = redactString(
        `${noise(next, 12).replace(/[\w@]/g, "")} ${secret} ${noise(next, 12).replace(/[\w@]/g, "")}`,
        DEFAULT_REDACTION,
        () => undefined,
      )
      expect(out).not.toContain(needleOf(secret))
    }
  })
})

describe("random input to the public functions", () => {
  it("never throws, whatever the text", () => {
    const next = generator(99)
    for (let i = 0; i < 300; i++) {
      const text = noise(next, Math.floor(next() * 200))
      expect(() => allOutputs(text), JSON.stringify(text)).not.toThrow()
      expect(() => deserializeError(text)).not.toThrow()
      expect(() => redactString(text, DEFAULT_REDACTION, () => undefined)).not.toThrow()
    }
  })
  it("keeps the output size within a fixed multiple of the input length bound", () => {
    const next = generator(5)
    for (const length of [1_000, 20_000, 70_000]) {
      const text = noise(next, length)
      const size = JSON.stringify(
        toLogProperties(normalizeError(new Error(text), { diagnostics: "full" })),
      ).length
      expect(size).toBeLessThan(65_536 * 8)
    }
  })
  it("takes time in line with the length of the text", () => {
    const next = generator(11)
    const small = noise(next, 8_000)
    const large = noise(next, 64_000)
    const run = (text: string) => () => void redactString(text, DEFAULT_REDACTION, () => undefined)
    // Quadratic work would cost about eight times; four and a half leaves room for noise.
    expect(growth(run(small), run(large), 8)).toBeLessThan(4.5)
  })
})
