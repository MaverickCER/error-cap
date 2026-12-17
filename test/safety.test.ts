import { describe, expect, it } from "vitest"
import {
  CORE_UNKNOWN,
  createErrorReport,
  createMessageResolver,
  createNormalizer,
  createRedactionPolicy,
  defineError,
  definitionsFromReport,
  deserializeError,
  extractSnippet,
  normalizeError,
  parseOrigin,
  renderErrorReportMarkdown,
  serializeError,
  stringifyError,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"

const secret = "internal secret"
const boom = (thrown: unknown) => (): never => {
  throw thrown
}
const wideAggregate = (): AggregateError =>
  new AggregateError(
    Array.from(
      { length: 50 },
      () => new Error(secret, { cause: new Error("c", { cause: new Error("d") }) }),
    ),
    secret,
  )
const deepChain = (): Error => {
  let chain = new Error(secret)
  for (let i = 0; i < 8; i++) chain = new Error("level", { cause: chain })
  return chain
}
const bad = <T = never>(value: unknown): T => value as T
const failure = (result: unknown): NormalizedError => {
  const [, error] = result as [undefined, NormalizedError]
  return error
}

describe("serializing errors that error-cap produced", () => {
  it("round-trips a large aggregate", () => {
    const text = stringifyError(normalizeError(wideAggregate()))
    expect(text).not.toContain(secret)
    expect(deserializeError(text).ok).toBe(true)
  })
  it("trims a chain deeper than the serializer's limit and says so", () => {
    const deep = normalizeError(deepChain(), { limits: { maxCauseDepth: 8 } })
    const out = serializeError(deep)
    expect(JSON.stringify(out)).toContain('"cause-depth"')
  })
  it("trims extra aggregate entries to the serializer's limit", () => {
    const out = serializeError(normalizeError(wideAggregate()), {
      limits: { maxAggregateErrors: 3 },
    })
    expect(out.aggregate?.errors).toHaveLength(3)
    expect(out.truncated).toContainEqual({ kind: "aggregate-count", where: "errors", omitted: 47 })
  })
})

describe("tryCatch never leaks when options are wrong", () => {
  it.each([
    ["bad serialize limits", boom(new Error(secret)), { serialize: { limits: bad({ nope: 1 }) } }],
    ["a large aggregate", boom(wideAggregate()), { serialize: {} }],
    ["a deep chain", boom(deepChain()), { limits: { maxCauseDepth: 8 }, serialize: {} }],
  ])("serialize returns only the public form for %s", (_name, work, options) => {
    const error = failure(tryCatch(work, options))
    expect(error.diagnostics).toBeUndefined()
    expect(JSON.stringify(error)).not.toContain(secret)
  })
  it.each([
    ["an unknown parser", { parser: "missing" }],
    ["bad groups", { groups: ["BAD"] }],
  ])("keeps unredacted text out when normalizing fails on %s", (_name, options) => {
    const redaction = createRedactionPolicy({ patterns: [/ACCT-\d+/g] })
    const error = failure(
      tryCatch(boom(new Error("ACCT-99887766")), { redaction, ...bad<object>(options) }),
    )
    expect(JSON.stringify(error)).not.toContain("ACCT-99887766")
  })
})

describe("tryCatch never throws or hangs", () => {
  it.each([
    ["bad limits", { limits: { nope: 1 } }],
    ["bad context", { context: { bogus: "x" } }],
  ])("returns invalid input with %s", async (_name, options) => {
    const error = failure(await tryCatch(bad<PromiseLike<number>>(5), bad<object>(options)))
    expect(error.identity.code).toBe("CORE.INVALID_INPUT")
  })
  it("settles a timeout when limits are invalid", async () => {
    const error = failure(
      await tryCatch(new Promise(() => {}), { timeoutMs: 5, limits: bad({ nope: 1 }) }),
    )
    expect(error.identity.code).toBe("CORE.TIMEOUT")
  })
  it("rejects a signal without removeEventListener", async () => {
    const signal = bad<AbortSignal>({ aborted: false, addEventListener: () => {} })
    const error = failure(await tryCatch(Promise.resolve(1), { signal }))
    expect(error.identity.code).toBe("CORE.INVALID_INPUT")
  })
  it("honors diagnostics, groups and hooks for core errors", async () => {
    const seen: string[] = []
    const error = failure(
      await tryCatch(bad<PromiseLike<number>>(5), {
        diagnostics: "off",
        groups: ["orders"],
        hooks: { onNormalized: (e: NormalizedError) => seen.push(e.identity.code) },
      }),
    )
    expect(error.diagnostics).toBeUndefined()
    expect(error.groups).toContain("orders")
    expect(seen).toEqual(["CORE.INVALID_INPUT"])
  })
})

describe("reports and messages", () => {
  const quiet = defineError({
    namespace: "ORDERS",
    code: "HELD",
    category: "unknown",
    publicMessage: "a\\|b\rc",
    troubleshooting: null,
    diagnosticMetadataKeys: ["orderId"],
  })
  it("rebuilds definitions from a report that includes CORE", () => {
    const report = createErrorReport({ package: "orders", sources: [quiet] })
    const definitions = definitionsFromReport(report)
    expect(() => createNormalizer({ definitions })).not.toThrow()
    expect(definitions.map((d) => d.identity.code)).toEqual(["ORDERS.HELD"])
  })
  it("keeps the metadata restriction through a report", () => {
    const report = createErrorReport({ package: "orders", sources: [quiet], omitCore: true })
    expect(definitionsFromReport(report)[0]?.diagnosticMetadataKeys).toEqual(["orderId"])
  })
  it("lists a definition once when it is also a core one", () => {
    const report = createErrorReport({ package: "p", sources: [CORE_UNKNOWN] })
    expect(report.errors.filter((e) => e.code === "CORE.UNKNOWN")).toHaveLength(1)
  })
  it("escapes backslashes and carriage returns in Markdown cells", () => {
    const report = createErrorReport({ package: "orders", sources: [quiet], omitCore: true })
    const markdown = renderErrorReportMarkdown(report)
    expect(markdown).toContain("a\\\\\\|b c")
    expect(markdown).not.toContain("\r")
  })
  it("ignores prototype names and empty strings", () => {
    const resolver = createMessageResolver({
      messages: { x: { en: "a {constructor} b" }, y: { en: "" } },
      defaultLocale: "en",
    })
    expect(resolver.text("x")?.text).toBe("a {constructor} b")
    expect(resolver.text("y")?.text).not.toBe("")
  })
})

describe("redaction has no side doors", () => {
  const email = "jane@example.com"
  it("redacts a secret that sits across the snippet position", () => {
    const source = 'const k = "sk_live_abcdefgh12345678"'
    const snippet = extractSnippet(source, 1, 19)
    expect(JSON.stringify(snippet)).not.toMatch(/sk_live|abcdefgh|12345678/)
    expect(extractSnippet("throw new Error(x)", 1, 11)).toEqual({
      before: "throw new ",
      at: "E",
      after: "rror(x)",
    })
  })
  it("does not read a stack frame out of the message", () => {
    for (const message of [`bad\n${email}:1:2`, "bad\n    at fake (/forged/file.ts:1:2)"]) {
      const origin = normalizeError(new Error(message)).diagnostics?.origin
      expect(origin?.file).toContain("safety.test")
    }
    expect(parseOrigin(`Error: x\n${email}:1:2`)).toBeUndefined()
  })
  it("rejects a timestamp that is not ISO 8601", () => {
    const context = { timestamp: `${email} 2020-01-01` }
    expect(() => normalizeError("x", { context })).toThrow(TypeError)
    const ok = normalizeError("x", { context: { timestamp: "2020-01-01T10:00:00.000Z" } })
    expect(ok.context?.timestamp).toBe("2020-01-01T10:00:00.000Z")
  })
  it("redacts object keys and bigints", () => {
    const failed = defineError({
      namespace: "PAY",
      code: "KEYS",
      category: "payment",
      publicMessage: "m",
      troubleshooting: null,
    })
    const thrown = failed.create({ details: { [email]: 1, n: 4242424242424242n } })
    const e = normalizeError(thrown, { definitions: [failed] })
    expect(JSON.stringify(e.public)).not.toMatch(/jane@|4242424242424242/)
  })
  it("keeps only the retry fields of a parser result", () => {
    const e = normalizeError("x", {
      parsers: [
        {
          id: "p",
          priority: 1,
          contract: 1 as const,
          match: () => true,
          parse: () => ({
            definition: CORE_UNKNOWN,
            retry: bad({ retryable: true, raw: email }),
          }),
        },
      ],
    })
    expect(JSON.stringify(e)).not.toContain(email)
  })
  it.each([
    ["truncations that are not a list", { truncations: 5 }],
    ["a source that is not text", { diagnostics: { source: 5 } }],
  ])("treats %s as a failed parser", (_name, extra) => {
    const e = normalizeError("x", {
      parsers: [
        {
          id: "p",
          priority: 1,
          contract: 1 as const,
          match: () => true,
          parse: () => bad({ definition: CORE_UNKNOWN, ...extra }),
        },
      ],
    })
    expect(e.truncated?.map((t) => t.kind)).toContain("parser-failed")
    expect(() => serializeError(e)).not.toThrow()
  })
})

describe("the serialized size limit", () => {
  it("holds even when the truncation list is what is large", () => {
    const where = (i: number): string => "€".repeat(1990) + String(i)
    const e = normalizeError("x")
    const huge = {
      ...e,
      truncated: Array.from({ length: 20 }, (_, i) => ({ kind: "circular", where: where(i) })),
    }
    const text = stringifyError(bad(huge))
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(65_536)
    expect(text).toContain("output-size")
    expect(deserializeError(text).ok).toBe(true)
  })
})

describe("a redaction pattern that throws", () => {
  class Throwing extends RegExp {
    override [Symbol.replace](): string {
      throw new Error("pattern failed")
    }
  }
  const redaction = { ...createRedactionPolicy(), patterns: [new Throwing("x", "g")] }

  it("hides the object key and records the failure", () => {
    const failed = defineError({
      namespace: "PAY",
      code: "THROWS",
      category: "payment",
      publicMessage: "m",
      troubleshooting: null,
    })
    const thrown = failed.create({ details: { orderxx: 1 } })
    const e = normalizeError(thrown, { definitions: [failed], redaction })
    expect(JSON.stringify(e.public)).not.toContain("orderxx")
    expect(e.truncated?.map((t) => t.kind)).toContain("redaction-failed")
  })
  it("hides the HTTP status text", () => {
    const response = { status: 500, statusText: "xx secret" }
    const e = normalizeHttpResponse(response, { redaction })
    expect(JSON.stringify(e)).not.toContain("secret")
  })
})
