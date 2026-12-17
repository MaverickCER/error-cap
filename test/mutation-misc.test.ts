import { describe, expect, it } from "vitest"
import {
  createErrorReport,
  createErrorStore,
  createNormalizer,
  createParserRegistry,
  defineError,
  deserializeError,
  normalizeError,
  parseOrigin,
  renderErrorReportMarkdown,
  serializeError,
  stringifyError,
  toOtelAttributes,
} from "../src/index.js"
import { DEFAULT_REDACTION, redactString } from "../src/redaction/index.js"
import { canonicalTag } from "../src/messages/index.js"
import { isParserRegistry } from "../src/parsers/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"
import { createStandardSchemaParser } from "../src/standard-schema/index.js"
import { createValibotParser } from "../src/valibot/index.js"
import { createFetchErrorParser } from "../src/fetch/index.js"

describe("canonicalTag grammar", () => {
  it.each([
    ["en", "en"],
    ["en-US", "en-us"],
    ["en_US", "en-us"],
    ["  en  ", "en"],
    ["abcdefgh", "abcdefgh"],
    ["en-abcdefgh", "en-abcdefgh"],
    ["en-a-b-c-d-e-f-g", "en-a-b-c-d-e-f-g"],
    ["zh-Hant-TW", "zh-hant-tw"],
  ])("accepts %s", (tag, out) => {
    expect(canonicalTag(tag)).toBe(out)
  })
  it.each([
    "e",
    "abcdefghi",
    "en-",
    "en-abcdefghi",
    "en-a-b-c-d-e-f-g-h",
    "en US",
    "en!",
    "!en",
    "1en",
    "12",
    "",
    "-en",
    "en--us",
  ])("rejects %j", (tag) => {
    expect(canonicalTag(tag)).toBeUndefined()
  })
})

describe("the report", () => {
  const def = defineError({
    namespace: "MISC",
    code: "CELLS",
    category: "unknown",
    publicMessage: "a|b\\c\nd",
    troubleshooting: null,
    developerMessage: "Dev {x}.",
    developerFix: "fix|it\r\nnow",
    summary: "Summary text.",
    since: "0.2.0",
    parameters: { x: { type: "text", reason: "test" } },
  })
  const report = createErrorReport({ package: "misc", sources: [def], omitCore: true })

  it("keeps the optional fields of a definition", () => {
    expect(report.errors[0]).toMatchObject({
      developerMessage: "Dev {x}.",
      summary: "Summary text.",
      since: "0.2.0",
    })
  })
  it("escapes backslashes, pipes and line breaks in a cell", () => {
    const row = renderErrorReportMarkdown(report).split("\n")[6] as string
    expect(row).toContain("| a\\|b\\\\c d |")
    expect(row).toContain("| fix\\|it now |")
  })
})

describe("redaction of token runs", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk"
  const run = (text: string): string => redactString(text, DEFAULT_REDACTION, () => undefined)

  it("redacts a token and leaves the dotted text after it", () => {
    expect(run(`${jwt}.trailing`)).toBe("[REDACTED].trailing")
  })
  it("redacts a token that follows plain dotted text", () => {
    expect(run(`name.part.${jwt}`)).not.toContain("eyJhbGci")
  })
  it("leaves dotted text with no token alone", () => {
    const text = "aaaaaaaaaa.bbbbbbbbbbbb.cccccccccc eyJ"
    expect(run(text)).toBe(text)
  })
})

describe("serialization", () => {
  const retired = defineError({
    namespace: "MISC",
    code: "OLD",
    category: "unknown",
    publicMessage: "Old.",
    troubleshooting: null,
    deprecated: { since: "1.0.0", replacedBy: "MISC.NEW", retired: true },
  })
  const plain = defineError({
    namespace: "MISC",
    code: "OLD2",
    category: "unknown",
    publicMessage: "Old.",
    troubleshooting: null,
    deprecated: { since: "1.0.0" },
  })
  const registry = createNormalizer({ definitions: [retired, plain] })

  it("keeps retired only when it is true", () => {
    const a = registry.normalize(retired.create({}))
    const back = deserializeError(JSON.parse(stringifyError(a)))
    expect(back.ok).toBe(true)
    expect(back.ok && back.error.deprecated).toEqual({
      since: "1.0.0",
      replacedBy: "MISC.NEW",
      retired: true,
    })
    const b = registry.normalize(plain.create({}))
    const back2 = deserializeError(JSON.parse(stringifyError(b)))
    expect(back2.ok && back2.error.deprecated).toEqual({ since: "1.0.0" })
  })

  it("fits at exactly the limit and cuts below it", () => {
    const error = normalizeError(
      new Error("x".repeat(400), { cause: new Error("y".repeat(400)) }),
      { diagnostics: "full", includeStack: false },
    )
    const size = (e: unknown): number => Buffer.byteLength(JSON.stringify(e))
    const seen = new Map<string, number>()
    for (
      let limit = 1;
      limit <= size(serializeError(error, { diagnostics: true })) + 5;
      limit += 1
    ) {
      const out = serializeError(error, {
        diagnostics: true,
        limits: { maxSerializedBytes: limit },
      })
      if (size(out) <= limit) seen.set(JSON.stringify(out), size(out))
    }
    expect(seen.size).toBeGreaterThanOrEqual(2)
    let fixed = 0
    for (const [text, bytes] of seen) {
      const again = serializeError(error, {
        diagnostics: true,
        limits: { maxSerializedBytes: bytes },
      })
      // The last-resort cut can be larger than the form before it, so it is not a fixed point.
      if (JSON.stringify(again) !== text) continue
      fixed++
      if (bytes > 1) {
        const below = serializeError(error, {
          diagnostics: true,
          limits: { maxSerializedBytes: bytes - 1 },
        })
        expect(JSON.stringify(below)).not.toBe(text)
      }
    }
    expect(fixed).toBeGreaterThanOrEqual(2)
  })
})

describe("parsers registry brand", () => {
  it("needs the brand and a snapshot function", () => {
    const brand = Symbol.for("error-cap.parser-registry")
    expect(isParserRegistry(createParserRegistry([]))).toBe(true)
    expect(isParserRegistry({ snapshot: () => [] })).toBe(false)
    expect(isParserRegistry({ [brand]: true })).toBe(false)
    expect(isParserRegistry({ [brand]: 1, snapshot: () => [] })).toBe(false)
    expect(isParserRegistry({ [brand]: true, snapshot: () => [] })).toBe(true)
    expect(isParserRegistry(null)).toBe(false)
    expect(isParserRegistry("x")).toBe(false)
  })
  it("returns false for a value whose getter throws", () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("no")
        },
      },
    )
    expect(isParserRegistry(hostile)).toBe(false)
  })
})

describe("origin", () => {
  it.each([
    ["line 0", "Error: x\n    at f (/app/a.js:0:5)"],
    ["column 0", "Error: x\n    at f (/app/a.js:5:0)"],
    ["unsafe", "Error: x\n    at f (/app/a.js:99999999999999999999:5)"],
  ])("rejects a frame with %s", (_n, stack) => {
    expect(parseOrigin(stack)).toBeUndefined()
  })
  it("accepts line 1 column 1", () => {
    expect(parseOrigin("Error: x\n    at f (/app/a.js:1:1)")).toMatchObject({ line: 1, column: 1 })
  })
  it("reads only the first 2000 characters of a frame line", () => {
    expect(parseOrigin(`Error: x\n    at ${"a".repeat(2100)} (/app/file.js:1:2)`)).toBeUndefined()
  })
})

describe("otel, store, node", () => {
  it("adds exception.message only when the error holds a message", () => {
    const withMessage = normalizeError(new Error("boom"), { diagnostics: "full" })
    expect(toOtelAttributes(withMessage, { exception: true })["exception.message"]).toBe("boom")
    const without = createNormalizer({ diagnostics: "off" }).normalize(new Error("boom"))
    expect(toOtelAttributes(without, { exception: true })).not.toHaveProperty("exception.message")
  })
  it("filters by minimum level", () => {
    const low = defineError({
      namespace: "MISC",
      code: "LOW",
      category: "unknown",
      publicMessage: "Low.",
      troubleshooting: null,
      level: "info",
    })
    const high = defineError({
      namespace: "MISC",
      code: "HIGH",
      category: "unknown",
      publicMessage: "High.",
      troubleshooting: null,
      level: "error",
    })
    const n = createNormalizer({ definitions: [low, high] })
    const store = createErrorStore()
    store.onNormalized(n.normalize(low.create({})))
    store.onNormalized(n.normalize(high.create({})))
    expect(store.entries().length).toBe(2)
    expect(store.entries({ minLevel: "error" }).map((e) => e.error.identity.code)).toEqual([
      "MISC.HIGH",
    ])
    expect(store.entries({ minLevel: "info" }).length).toBe(2)
  })
  it("returns the error unchanged with no usable reader", async () => {
    const error = normalizeError(new Error("x"), { diagnostics: "full" })
    expect(await attachSourceSnippet(error, undefined as never)).toBe(error)
    expect(await attachSourceSnippet(error, {} as never)).toBe(error)
  })
})

describe("adapters", () => {
  it("list what they can produce", () => {
    expect((createValibotParser().produces ?? []).length).toBeGreaterThan(0)
    expect((createStandardSchemaParser().produces ?? []).length).toBeGreaterThan(0)
    const produced = createFetchErrorParser().produces ?? []
    const codes = produced.map((d) => d.identity.code)
    expect(codes).toContain("CORE.TIMEOUT")
    expect(codes).toContain("CORE.CANCELLED")
    expect(codes.length).toBeGreaterThan(2)
  })
  it("does not read a function as a Stripe error body", () => {
    const parser = createStripeErrorParser()
    const n = createNormalizer({ parsers: [parser] })
    const fn = Object.assign(() => undefined, { type: "card_error" })
    expect(n.normalize({ error: fn }).identity.code).toBe("CORE.UNKNOWN")
  })
})
