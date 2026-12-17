import { describe, expect, it } from "vitest"
import { defineError, toLogProperties, tryCatch, normalizeError } from "../src/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import { createDatabaseErrorParser } from "../src/database/index.js"
import { createFetchErrorParser } from "../src/fetch/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"
import { createStandardSchemaParser } from "../src/standard-schema/index.js"
import { createValibotParser } from "../src/valibot/index.js"
import type { ErrorParser } from "../src/parsers/index.js"

// Words a caller typed: not identifier-shaped, so the default mode keeps none of them.
const S = "my dog is called Rex and lives at number five"
const WORDS = ["dog", "Rex", "lives"]

const CASES: ReadonlyArray<readonly [string, ErrorParser, unknown]> = [
  [
    "stripe",
    createStripeErrorParser(),
    {
      type: "invalid_request_error",
      rawType: "invalid_request_error",
      param: S,
      doc_url: `https://x.test/${encodeURIComponent(S)}?q=${S}`,
      requestId: S,
      decline_code: S,
      payment_intent: { id: S },
      advice_code: S,
      network_decline_code: S,
      code: S,
      message: S,
      statusCode: 400,
    },
  ],
  [
    "postgres",
    createDatabaseErrorParser({ driver: "postgres" }),
    { code: "23505", severity: "ERROR", table: S, constraint: S, schema: S, message: S },
  ],
  [
    "valibot",
    createValibotParser(),
    { issues: [{ kind: "schema", type: S, message: S, path: [{ key: S }] }] },
  ],
  ["standard-schema", createStandardSchemaParser(), { issues: [{ message: S, path: [S] }] }],
  [
    "fetch",
    createFetchErrorParser(),
    Object.assign(new TypeError(S), { cause: { code: "ENOTFOUND", hostname: S } }),
  ],
  [
    "an app's own parser",
    {
      contract: 1,
      id: "app.own",
      priority: 100,
      match: () => true,
      parse: () => ({
        definition: createStripeErrorParser().produces![0]!,
        details: { field: S, nested: [{ [S]: S }] },
        diagnostics: {
          source: S,
          provider: S,
          originalCode: S,
          message: S,
          metadata: { column: S },
        },
      }),
    },
    new Error(S),
  ],
]

const leaks = (value: unknown): string[] => {
  const text = JSON.stringify(value)
  return WORDS.filter((word) => text.includes(word))
}

describe("an adapter keeps no thrown string in default logs", () => {
  it.each(CASES)("%s through normalizeError", (_name, parser, thrown) => {
    const error = normalizeError(thrown, { parsers: [parser] })
    expect(leaks(error)).toEqual([])
    expect(leaks(toLogProperties(error))).toEqual([])
  })
  it.each(CASES)("%s through tryCatch", (_name, parser, thrown) => {
    const [, error] = tryCatch(
      () => {
        throw thrown
      },
      { parsers: [parser] },
    )
    expect(leaks(toLogProperties(error!))).toEqual([])
  })
  it("normalizeHttpResponse", () => {
    const error = normalizeHttpResponse(
      {
        status: 400,
        statusText: S,
        headers: {},
        body: { error: { type: "invalid_request_error", param: S, message: S, doc_url: S } },
      },
      { parsers: [createStripeErrorParser()] },
    )
    expect(leaks(toLogProperties(error))).toEqual([])
  })
  it("keeps an identifier-shaped name, which is what makes a log useful", () => {
    const error = normalizeError(
      { code: "23505", severity: "ERROR", table: "users", constraint: "users_email_key" },
      { parsers: [createDatabaseErrorParser({ driver: "postgres" })] },
    )
    expect(error.diagnostics?.metadata).toMatchObject({
      table: "users",
      constraint: "users_email_key",
    })
  })
  it("keeps the string under full diagnostics", () => {
    const error = normalizeError(
      { code: "23505", severity: "ERROR", table: "orders by Rex" },
      { parsers: [createDatabaseErrorParser({ driver: "postgres" })], diagnostics: "full" },
    )
    expect(error.diagnostics?.metadata?.["table"]).toBe("orders by Rex")
  })
})

describe("nothing a custom parser read reaches a default log, whatever field it put it in", () => {
  const TEMPLATED = defineError({
    namespace: "APP",
    code: "TEMPLATED",
    category: "unknown",
    publicMessage: "m",
    troubleshooting: null,
    developerMessage: "failed on {name} at {path}",
    developerFix: "check {name}",
  })
  // Seeded strings of words with spaces and punctuation: none is identifier-shaped.
  let seed = 20261216
  const next = (): number => (seed = (seed * 48271) % 2147483647)
  const PIECES = ["dog", "Rex", "lives", " ", " at ", "@", "/", ": ", "'", "\n"]
  const hostile = (): string => {
    let out = "Rex "
    for (let i = next() % 12; i >= 0; i--) out += PIECES[next() % PIECES.length] ?? ""
    return out
  }
  it("through parameters, fields, details and metadata, in 100 seeded cases", () => {
    for (let round = 0; round < 100; round++) {
      const text = hostile()
      const parser: ErrorParser = {
        contract: 1,
        id: "app.templated",
        priority: 100,
        produces: [TEMPLATED],
        match: () => true,
        parse: () => ({
          definition: TEMPLATED,
          parameters: { name: text, path: { deep: [text] } },
          fields: [{ path: [text], code: text as never }],
          details: { [text]: text },
          diagnostics: { metadata: { column: text }, fix: text, originalCode: text },
        }),
      }
      const error = normalizeError(new Error(text), { parsers: [parser] })
      expect(leaks(toLogProperties(error)), JSON.stringify(text)).toEqual([])
      expect(leaks(error), JSON.stringify(text)).toEqual([])
    }
  })
})

describe("a stack whose message was emptied after it was built", () => {
  it("keeps no line of the old message", () => {
    const thrown = new Error("first line Rex\n    at secretfn_dog (x.js:1:1)")
    void thrown.stack
    thrown.message = ""
    expect(leaks(normalizeError(thrown))).toEqual([])
  })
  it("still keeps the frames of an error thrown with no message", () => {
    expect(normalizeError(new Error()).diagnostics?.stack).toContain("at ")
  })
})
