import { createNormalizer, normalizeError } from "./full.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  coreErrors,
  createCancellationParser,
  createErrorStore,
  createParserRegistry,
  createRedactionPolicy,
  defineError,
  extractSnippet,
  fingerprintOf,
  parseOrigin,
  resolveLimits,
  DEFAULT_LIMITS,
  withSnippet,
  type ErrorParser,
  type NormalizedError,
  type ParserContext,
  type ParserResult,
} from "../src/index.js"
import { mergeContext, parseContext } from "../src/context/index.js"
import { redactString, shouldRedactValue, DEFAULT_REDACTION } from "../src/redaction/index.js"
import {
  Collector,
  newPass,
  readArray,
  readInheritedString,
  readLength,
  readNativeStack,
  toJsonRecord,
} from "../src/safe/index.js"

afterEach(() => {
  vi.restoreAllMocks()
})

const noop = (): void => undefined
const clean = (text: string): string => redactString(text, DEFAULT_REDACTION, noop)
const pass = (limits = {}) => newPass(resolveLimits(limits), DEFAULT_REDACTION)

/** A parser that matches everything and returns `result` on top of CORE.UNKNOWN. */
const fixed = (result: Partial<ParserResult>): ErrorParser => ({
  id: "cov.fixed",
  priority: 1,
  contract: 1 as const,
  match: () => true,
  parse: () => ({ definition: coreErrors.UNKNOWN, ...result }),
})

const revoked = (): object => {
  const { proxy, revoke } = Proxy.revocable({}, {})
  revoke()
  return proxy
}

describe("cancellation parser", () => {
  const abort = Object.assign(new Error("stop"), { name: "AbortError" })
  const parser = createCancellationParser({
    id: "cov.cancel",
    isCancellation: (input) => input instanceof Error && input.name === "AbortError",
  })
  it("defaults to priority 0 and maps only its own evidence to CORE.CANCELLED", () => {
    expect(parser.priority).toBe(0)
    const n = createNormalizer({ parsers: [parser] })
    expect(n.normalize(abort).identity.code).toBe("CORE.CANCELLED")
    expect(n.normalize(new Error("AbortError")).identity.code).toBe("CORE.UNKNOWN")
  })
  it("keeps an explicit priority and hands the parser context to the check", () => {
    let limit: number | undefined
    const high = createCancellationParser({
      id: "cov.cancel",
      priority: 7,
      isCancellation: (_input, context) => {
        limit = context.limits.maxCauseDepth
        return false
      },
    })
    expect(high.priority).toBe(7)
    expect(normalizeError("x", { parsers: [high] }).identity.code).toBe("CORE.UNKNOWN")
    expect(limit).toBe(DEFAULT_LIMITS.maxCauseDepth)
  })
})

describe("limits", () => {
  it("returns the defaults themselves without overrides and ignores undefined values", () => {
    expect(resolveLimits()).toBe(DEFAULT_LIMITS)
    const merged = resolveLimits({ maxCauseDepth: undefined, maxErrorNodes: 3 } as never)
    expect(merged).toEqual({ ...DEFAULT_LIMITS, maxErrorNodes: 3 })
    expect(Object.isFrozen(merged)).toBe(true)
  })
})

describe("context", () => {
  const parse = (value: unknown) => parseContext(value, pass(), new Collector())

  it.each([
    ["a string", "x"],
    ["null", null],
    ["an array", ["x"]],
    ["an empty string value", { requestId: "" }],
    ["an oversized timestamp", { timestamp: `2026-01-01${" ".repeat(60)}` }],
    [
      "an object whose keys cannot be listed",
      new Proxy(
        {},
        {
          ownKeys() {
            throw new Error("trap")
          },
        },
      ),
    ],
  ])("rejects %s", (_name, value) => {
    expect(parse(value)).toBeUndefined()
  })

  it("rejects an accessor without calling it", () => {
    let called = false
    const value = Object.defineProperty({}, "requestId", {
      enumerable: true,
      get: () => {
        called = true
        return "r"
      },
    })
    expect(parse(value)).toBeUndefined()
    expect(called).toBe(false)
  })

  it("rejects a property that fails on the second descriptor read", () => {
    let reads = 0
    const value = new Proxy(
      { requestId: "r" },
      {
        getOwnPropertyDescriptor(target, key) {
          if (++reads > 1) throw new Error("trap")
          return Reflect.getOwnPropertyDescriptor(target, key)
        },
      },
    )
    expect(parse(value)).toBeUndefined()
  })

  it("skips undefined values and returns a frozen copy", () => {
    const out = parse({ requestId: undefined, traceId: "t" })
    expect(out).toEqual({ traceId: "t" })
    expect(Object.isFrozen(out)).toBe(true)
  })

  it("merges keys that agree, even when conflicts throw", () => {
    expect(mergeContext(undefined, { traceId: "t" }, "throw")).toEqual({ traceId: "t" })
    expect(mergeContext({ traceId: "t" }, { traceId: "t", domain: "d" }, "throw")).toEqual({
      traceId: "t",
      domain: "d",
    })
    expect(() => mergeContext({ traceId: "t" }, { traceId: "u" }, "throw")).toThrow(
      'Context "traceId" is already set to a different value.',
    )
  })

  it("makes normalize throw for an invalid call context only", () => {
    const n = createNormalizer({ context: { domain: "shop" } })
    expect(n.normalize("x").context).toEqual({ domain: "shop" })
    expect(n.normalize("x", { context: { traceId: "t" } }).context).toEqual({ traceId: "t" })
    expect(() => n.normalize("x", { context: { nope: "1" } as never })).toThrow(TypeError)
  })
})

describe("parser registry", () => {
  const good: ErrorParser = {
    id: "a",
    priority: 0,
    contract: 1 as const,
    match: () => false,
    parse: () => undefined,
  }

  it.each([
    ["not an object", 5],
    ["null", null],
    ["a numeric id", { ...good, id: 1 }],
    ["an upper-case id", { ...good, id: "A" }],
    ["no match", { ...good, match: undefined }],
    ["no parse", { ...good, parse: "x" }],
    ["a text priority", { ...good, priority: "1" }],
    ["an infinite priority", { ...good, priority: Infinity }],
  ])("refuses %s", (_name, parser) => {
    expect(() => createParserRegistry().register(parser as never)).toThrow(TypeError)
  })

  it("reports what it holds and whether a removal happened", () => {
    const registry = createParserRegistry([good])
    expect(registry.has("a")).toBe(true)
    expect(() => registry.register(good)).toThrow('Parser "a" is already registered.')
    expect(registry.remove("a")).toBe(true)
    expect(registry.remove("a")).toBe(false)
    expect(registry.has("a")).toBe(false)
    expect(registry.snapshot()).toEqual([])
  })

  it("is shared by reference with a normalizer", () => {
    const registry = createParserRegistry()
    const n = createNormalizer({ parsers: registry })
    expect(n.parsers).toBe(registry)
    registry.register(createCancellationParser({ id: "late", isCancellation: () => true }))
    expect(n.normalize("x").identity.code).toBe("CORE.CANCELLED")
  })

  it("gives parsers bounded, getter-free readers", () => {
    const seen: Record<string, unknown> = {}
    const list = [1, 2, 3]
    const parser: ErrorParser = {
      id: "cov.reader",
      priority: 1,
      contract: 1 as const,
      match: (_input, ctx: ParserContext) => {
        seen["inspectPrimitive"] = ctx.inspect("text").size
        seen["inspect"] = [...ctx.inspect({ a: 1, [Symbol("s")]: 2 })]
        seen["all"] = ctx.readArray(list)
        seen["some"] = ctx.readArray(list, 2)
        seen["notArray"] = ctx.readArray("abc")
        seen["length"] = ctx.arrayLength(list)
        seen["noLength"] = ctx.arrayLength({ length: 3 })
        seen["revokedLength"] = ctx.arrayLength(revoked())
        seen["found"] = ctx.findDefinition("CORE.TIMEOUT")?.identity.code
        seen["missing"] = ctx.findDefinition("CORE.TIMEOUT", 9)
        return false
      },
      parse: () => undefined,
    }
    normalizeError("x", { parsers: [parser] })
    expect(seen).toEqual({
      inspectPrimitive: 0,
      inspect: [["a", 1]],
      all: [1, 2, 3],
      some: [1, 2],
      notArray: undefined,
      length: 3,
      noLength: undefined,
      revokedLength: undefined,
      found: "CORE.TIMEOUT",
      missing: undefined,
    })
  })

  it("runs the next parser when one declines, and records what a parser dropped", () => {
    const decline: ErrorParser = { ...good, id: "first", priority: 9, match: () => true }
    const out = normalizeError("x", {
      parsers: [
        decline,
        fixed({
          truncations: [
            { kind: "validation-issues", where: "issues", omitted: 4 },
            { kind: 3 } as never,
          ],
          diagnostics: { source: "lib", provider: "acme", originalCode: "E9", fix: "Do it." },
        }),
      ],
    })
    expect(out.truncated).toEqual([{ kind: "validation-issues", where: "issues", omitted: 4 }])
    expect(out.diagnostics).toMatchObject({
      source: "lib",
      provider: "acme",
      originalCode: "E9",
      fix: "Do it.",
    })
  })

  it.each([
    ["a non-object", 5],
    ["a bad retry", { definition: coreErrors.UNKNOWN, retry: { retryable: "no" } }],
    ["causes that are not an array", { definition: coreErrors.UNKNOWN, causes: "c" }],
    ["an aggregate that is not an array", { definition: coreErrors.UNKNOWN, aggregate: {} }],
  ])("skips a parser that returns %s", (_name, result) => {
    const out = normalizeError("x", {
      parsers: [{ ...good, id: "bad", match: () => true, parse: () => result as never }],
    })
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    expect(out.truncated).toEqual([{ kind: "parser-failed", where: "bad" }])
  })
})

describe("normalize: groups and options", () => {
  it.each([[["Bad Group"]], [Array.from({ length: 11 }, (_, i) => `g${i}`)]])(
    "refuses the groups %j at creation",
    (groups) => {
      expect(() => createNormalizer({ groups })).toThrow(TypeError)
    },
  )
  it("filters what a groups function returns and ignores one that throws", () => {
    expect(
      normalizeError("x", { groups: (d) => [d.namespace.toLowerCase(), "NOT VALID"] }).groups,
    ).toEqual(["core"])
    const out = normalizeError("x", {
      groups: () => {
        throw new Error("boom")
      },
    })
    expect(out.groups).toEqual([])
  })
  it("uses the parser named in the options and rejects an unknown one", () => {
    const n = createNormalizer({ parsers: [fixed({})], parser: "cov.fixed" })
    expect(n.normalize("x").identity.code).toBe("CORE.UNKNOWN")
    expect(() => createNormalizer({ parser: "nope" }).normalize("x")).toThrow(
      'No parser registered with id "nope".',
    )
  })
  it("can leave diagnostics or only the stack out", () => {
    expect(normalizeError(new Error("x"), { diagnostics: "off" }).diagnostics).toBeUndefined()
    const out = normalizeError(new Error("x"), { includeStack: false })
    expect(out.diagnostics?.stack).toBeUndefined()
    expect(out.diagnostics?.origin?.file).toContain("coverage-core")
  })
})

describe("normalize: recognition", () => {
  const known = defineError({
    namespace: "COV",
    code: "KNOWN",
    category: "database",
    publicMessage: "Known.",
    troubleshooting: null,
    version: 2,
    parameters: { id: { type: "text", reason: "test" } },
    docs: "https://example.test/known",
    developerFix: "Restart.",
    diagnosticMetadataKeys: ["keep"],
  })
  const n = createNormalizer({ definitions: [known] })

  it("recognizes a registered identity or a code with a version", () => {
    expect(n.normalize({ identity: known.identity }).identity.code).toBe("COV.KNOWN")
    expect(n.normalize({ code: "COV.KNOWN", version: 2 }).identity.code).toBe("COV.KNOWN")
    expect(n.normalize({ code: "COV.KNOWN", version: 1 }).identity.code).toBe("CORE.UNKNOWN")
    const stale = { identity: { ...known.identity, version: 3 } }
    expect(n.normalize(stale).identity.code).toBe("CORE.UNKNOWN")
    expect(n.normalize({ code: "ERR_CANCELED" }).identity.code).toBe("CORE.CANCELLED")
  })

  it("keeps only allowed metadata, declared parameters and the definition's docs and fix", () => {
    const out = n.normalize({
      code: "COV.KNOWN",
      metadata: { keep: 1, drop: 2 },
      parameters: { other: 1 },
    })
    expect(out.diagnostics?.metadata).toEqual({ keep: 1, thrownType: "object" })
    expect(out.public.parameters).toBeUndefined()
    expect(out.diagnostics?.docs).toBe("https://example.test/known")
    expect(out.diagnostics?.fix).toBe("Restart.")
    expect(out.diagnostics?.originalCode).toBe("COV.KNOWN")
  })

  it("keeps a numeric code as the original code", () => {
    expect(normalizeError({ code: 42 }).diagnostics?.originalCode).toBe("42")
  })

  it("prefers a name or type the metadata supplies over the derived one", () => {
    const own = defineError({
      namespace: "COV",
      code: "OWN",
      category: "runtime",
      publicMessage: "Own.",
      troubleshooting: null,
    })
    const only = createNormalizer({ definitions: [own] })
    const thrown = own.create({ metadata: { errorName: "Mine" } })
    expect(only.normalize(thrown).diagnostics?.metadata).toEqual({ errorName: "Mine" })
    const plain = { code: "COV.OWN", metadata: { thrownType: "custom" } }
    expect(only.normalize(plain).diagnostics?.metadata).toEqual({ thrownType: "custom" })
  })

  it("names the thrown primitive and keeps its text", () => {
    expect(normalizeError(null).diagnostics).toMatchObject({
      thrownType: "null",
      metadata: { thrownType: "null" },
    })
    expect(normalizeError(12).diagnostics).toMatchObject({
      message: "12",
      thrownType: "number",
      metadata: { thrownType: "number" },
    })
    expect(normalizeError(Symbol("why")).diagnostics?.message).toBe("Symbol(why)")
  })

  it("leaves out the text of a function", () => {
    const hostile = Object.assign(() => 1, {
      toString: (): string => {
        throw new Error("no")
      },
    })
    expect(normalizeError(hostile).diagnostics).toMatchObject({
      thrownType: "function",
      metadata: { thrownType: "function" },
    })
  })

  it("reads the stack and name of a native error that has no own message", () => {
    const out = normalizeError(new TypeError())
    expect(out.diagnostics?.metadata).toEqual({ errorName: "TypeError" })
    expect(out.diagnostics?.stack).toContain("TypeError")
    expect(out.diagnostics?.message).toBeUndefined()
  })

  it("treats a value with a message or a stack as an error when the runtime cannot say", () => {
    const empty = new TypeError()
    // A runtime without `Error.isError` gets one for this test, so that it can throw.
    const added = !("isError" in Error)
    if (added) Object.defineProperty(Error, "isError", { value: () => false, configurable: true })
    const spy = vi
      .spyOn(Error as unknown as { isError: () => boolean }, "isError")
      .mockImplementation(() => {
        throw new Error("unsupported")
      })
    const out = normalizeError({ stack: "Error\n    at run (/app/a.ts:2:3)", cause: "why" })
    const unknowable = normalizeError(empty)
    spy.mockRestore()
    if (added) Reflect.deleteProperty(Error, "isError")
    expect(out.diagnostics?.origin).toEqual({
      file: "/app/a.ts",
      line: 2,
      column: 3,
      function: "run",
    })
    expect(out.causes[0]?.diagnostics?.message).toBe("why")
    expect(unknowable.diagnostics?.metadata).toEqual({ thrownType: "object" })
  })

  it("looks for the origin only in the first 20000 characters of a stack", () => {
    const stack = `${"x\n".repeat(10_000)}    at run (/app/a.ts:2:3)`
    const out = normalizeError({ stack })
    expect(out.diagnostics?.origin).toBeUndefined()
    expect(out.diagnostics?.stack?.length).toBe(DEFAULT_LIMITS.maxStringLength)
  })

  it("still returns an unknown error when reading the input overflows the call stack", () => {
    let error = new Error("leaf")
    for (let i = 0; i < 50_000; i++) error = new Error("node", { cause: error })
    const out = normalizeError(error, {
      includeStack: false,
      limits: {
        maxCauseDepth: 100_000,
        maxErrorNodes: 100_000,
        maxInspectedProperties: 1_000_000,
      },
    })
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    expect(out.causes).toEqual([])
    expect(out.truncated).toEqual([{ kind: "inspection-failed" }])
  })
})

describe("normalize: relations", () => {
  it("counts the causes it had to skip once the error budget is used", () => {
    const out = normalizeError("x", {
      parsers: [
        {
          ...fixed({ causes: ["a", "b", "c"] }),
          match: (input) => input === "x",
        },
      ],
      limits: { maxErrorNodes: 2 },
    })
    expect(out.causes).toHaveLength(1)
    expect(out.truncated).toEqual([{ kind: "error-count", where: "causes", omitted: 2 }])
  })
  it("ignores an undefined cause and an errors property that is not an array", () => {
    const out = normalizeError({ message: "m", cause: undefined, errors: "nope" })
    expect(out.causes).toEqual([])
    expect(out.aggregate).toBeUndefined()
  })
  it("reports a self-referencing aggregate as circular", () => {
    const error: Record<string, unknown> = { message: "m" }
    error["errors"] = [error]
    const out = normalizeError(error)
    expect(out.aggregate?.errors).toEqual([])
    expect(out.truncated).toEqual([{ kind: "circular", where: "aggregate" }])
  })
})

describe("origin and snippets", () => {
  it("skips dependency, runtime, native and anonymous frames", () => {
    const stack = [
      "Error: x",
      "    at a (/app/node_modules/pkg/i.js:1:1)",
      "    at node:internal/process:2:2",
      "    at b (x(native):3:3)",
      "    at native code:4:4",
      "    at <anonymous>:5:5",
      "    at <anonymous> (/app/main.ts:6:7)",
    ].join("\n")
    expect(parseOrigin(stack)).toEqual({ file: "/app/main.ts", line: 6, column: 7 })
  })

  it("reads Firefox and Safari frames with and without a function name", () => {
    expect(parseOrigin("load@https://site.test/a.js:8:9")).toEqual({
      file: "https://site.test/a.js",
      line: 8,
      column: 9,
      function: "load",
    })
    expect(parseOrigin("@https://site.test/a.js:8:9")).toEqual({
      file: "https://site.test/a.js",
      line: 8,
      column: 9,
    })
  })

  it("stops after about 200 lines and cuts long names", () => {
    const frame = "    at run (/app/a.ts:1:2)"
    expect(parseOrigin(`${"x\n".repeat(199)}${frame}`)?.line).toBe(1)
    expect(parseOrigin(`${"x\n".repeat(202)}${frame}`)).toBeUndefined()
    const long = parseOrigin(`    at ${"f".repeat(300)} (/${"d".repeat(700)}.ts:1:2)`)
    expect(long?.function).toBe("f".repeat(200))
    expect(long?.file.length).toBe(500)
    expect(parseOrigin(`    at run (/app/a.ts:1:2)${" ".repeat(3000)}`)?.file).toBe("/app/a.ts")
  })

  it.each([
    ["a zero line", 0, 1],
    ["a zero column", 1, 0],
    ["a fractional line", 1.5, 1],
    ["a fractional column", 1, 1.5],
    ["a line past the end", 3, 1],
    ["a column past the end", 2, 5],
  ])("has no snippet for %s", (_name, line, column) => {
    expect(extractSnippet("ab\ncd", line, column)).toBeUndefined()
  })

  it("keeps a surrogate pair whole, honours the radius and keeps a trailing half", () => {
    expect(extractSnippet("ab😀cd", 1, 3, undefined, 1)).toEqual({
      before: "b",
      at: "😀",
      after: "c",
    })
    expect(extractSnippet("a\ud83d", 1, 2)).toEqual({ before: "a", at: "\ud83d", after: "" })
  })

  it("returns the same error when there is nothing to cut", () => {
    const bare = normalizeError("x")
    expect(withSnippet(bare, "abc")).toBe(bare)
    const none = normalizeError("x", { diagnostics: "off" })
    expect(withSnippet(none, "abc")).toBe(none)
    const outside: NormalizedError = {
      ...bare,
      diagnostics: { origin: { file: "/a.ts", line: 9, column: 1 } },
    }
    expect(withSnippet(outside, "abc")).toBe(outside)
  })

  it("fingerprints by file name and function when there is no snippet", () => {
    const at = (file: string, fn?: string): NormalizedError => ({
      ...normalizeError("x"),
      diagnostics: {
        origin: { file, line: 1, column: 1, ...(fn === undefined ? {} : { function: fn }) },
      },
    })
    expect(fingerprintOf(at("/srv/app/pay.ts", "charge"))).toBe("CORE.UNKNOWN@1|pay.ts:charge")
    expect(fingerprintOf(at("C:\\app\\pay.ts"))).toBe("CORE.UNKNOWN@1|pay.ts")
    expect(fingerprintOf(normalizeError("x", { diagnostics: "off" }))).toBe("CORE.UNKNOWN@1")
  })
})

describe("error store", () => {
  it("keeps 200 fingerprints by default, ordered by last sighting", () => {
    const store = createErrorStore()
    const base = normalizeError("x", { diagnostics: "off" })
    const numbered = (i: number): NormalizedError => ({
      ...base,
      identity: { namespace: "COV", code: `COV.E${i}`, version: 1 },
    })
    for (let i = 0; i < 201; i++) store.onNormalized(numbered(i))
    store.onNormalized(numbered(1))
    const rows = store.entries()
    expect(rows).toHaveLength(200)
    expect(rows[0]?.fingerprint).toBe("COV.E1@1")
    expect(rows[0]?.count).toBe(2)
    expect(rows.map((r) => r.fingerprint)).not.toContain("COV.E0@1")
    expect(store.total()).toBe(202)
  })

  it("tells listeners about a clear", () => {
    const store = createErrorStore()
    let calls = 0
    store.subscribe(() => calls++)
    store.onNormalized(normalizeError("x"))
    store.clear()
    expect(calls).toBe(2)
    expect(store.entries()).toEqual([])
  })
})

describe("redaction", () => {
  it.each([
    ["a long replacement", { replacement: "x".repeat(101) }],
    ["a numeric replacement", { replacement: 1 }],
    ["an empty key", { keys: [""] }],
    ["a numeric key", { keys: [1] }],
    ["an empty path", { paths: [""] }],
    ["a numeric path", { paths: [1] }],
    ["a text pattern", { patterns: ["x"] }],
  ])("refuses %s", (_name, options) => {
    expect(() => createRedactionPolicy(options as never)).toThrow(TypeError)
  })

  it("adds the global flag once and keeps other flags", () => {
    const policy = createRedactionPolicy({ patterns: [/abc/i, /d/g] })
    expect(policy.patterns.map((p) => p.flags)).toEqual(["gi", "g"])
    expect(redactString("ABC abc dd", policy, noop)).toBe(
      "[REDACTED] [REDACTED] [REDACTED][REDACTED]",
    )
  })

  it("matches paths of equal length, segment by segment", () => {
    const policy = createRedactionPolicy({ paths: ["a.*.c"] })
    const hit = (path: string[]) => shouldRedactValue(policy, path, "v", noop)
    expect(hit(["a", "b", "c"])).toBe(true)
    expect(hit(["a", "b", "d"])).toBe(false)
    expect(hit(["a", "c"])).toBe(false)
    expect(hit(["__"])).toBe(false)
  })

  it("redacts when the callback says so and only for a true answer", () => {
    const policy = createRedactionPolicy({
      shouldRedact: ({ value }) => (value === "hide" ? true : ("yes" as never)),
    })
    expect(shouldRedactValue(policy, ["k"], "hide", noop)).toBe(true)
    expect(shouldRedactValue(policy, ["k"], "show", noop)).toBe(false)
  })

  it.each(["2001:db8:85a3:0:0:8a2e:370:7334", "2001:db8::7334", "::1", "fe80::1ff:fe23:4567:890a"])(
    "redacts the IPv6 address %s",
    (address) => {
      expect(clean(`from ${address} now`)).toBe("from [REDACTED] now")
    },
  )

  it.each([
    "12:30",
    "12:30:45",
    "a:::b",
    "1::2::3",
    "12345::1",
    "1:2:3:4:5:6:7:8:9:a:b",
    "deadbeef",
    "4111 1111 1111 1112",
  ])("leaves %s alone", (text) => {
    expect(clean(`at ${text} now`)).toBe(`at ${text} now`)
  })

  it("redacts private keys, phone numbers, SSNs, IBANs and card numbers", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----"
    expect(clean(`k ${pem} end`)).toBe("k [REDACTED] end")
    expect(clean("-----BEGIN PRIVATE KEY-----\nunterminated")).toBe("[REDACTED]")
    expect(clean("call +44 20 7946 0958 about 078-05-1120")).toBe(
      "call [REDACTED] about [REDACTED]",
    )
    expect(clean("to GB82WEST12345698765432 and 4111-1111-1111-1111")).toBe(
      "to [REDACTED] and [REDACTED]",
    )
  })
})

describe("safe readers", () => {
  it("bounds the records one collector keeps and drops empty counts", () => {
    const c = new Collector()
    c.add("circular", "a", 0)
    c.add("circular", "a", 5)
    for (let i = 0; i < 30; i++) c.add("unsafe-key", `k${i}`)
    expect(c.records).toHaveLength(20)
    expect(c.records[0]).toEqual({ kind: "circular", where: "a" })
  })

  it("stops reading an array when the property budget runs out", () => {
    const c = new Collector()
    expect(readArray([1, 2, 3], 10, pass({ maxInspectedProperties: 1 }), c, "list")).toEqual([1])
    expect(c.records).toEqual([{ kind: "property-limit", where: "list", omitted: 2 }])
  })

  it("records an array it cannot inspect, and reads holes and getters as undefined", () => {
    const c = new Collector()
    const hostile = new Proxy([1], {
      getOwnPropertyDescriptor() {
        throw new Error("trap")
      },
    })
    expect(readArray(hostile, 5, pass(), c, "list")).toBeUndefined()
    expect(readLength(hostile)).toBeUndefined()
    expect(c.records).toEqual([{ kind: "inspection-failed", where: "list" }])
    let called = false
    const sparse = new Array<unknown>(2)
    Object.defineProperty(sparse, "1", {
      get: () => {
        called = true
        return 1
      },
    })
    expect(readArray(sparse, 5, pass(), c, "list")).toEqual([undefined, undefined])
    expect(called).toBe(false)
  })

  it("reads a stack that is a value or a built-in getter, never a user getter", () => {
    expect(readNativeStack({ stack: "s" })).toBe("s")
    expect(readNativeStack({ stack: 1 })).toBeUndefined()
    expect(readNativeStack({})).toBeUndefined()
    expect(readNativeStack(revoked())).toBeUndefined()
    let called = false
    const user = {
      get stack(): string {
        called = true
        return "s"
      },
    }
    expect(readNativeStack(user)).toBeUndefined()
    expect(called).toBe(false)
    expect(readNativeStack(Object.defineProperty({}, "stack", { set: noop }))).toBeUndefined()
    const error = new Error("native")
    expect(readNativeStack(error)).toContain("Error: native")
    const nonText = new Error("x")
    ;(nonText as { stack: unknown }).stack = 5
    expect(readNativeStack(nonText)).toBeUndefined()
  })

  it("finds an inherited text property through at most six levels", () => {
    let deep: object = { name: "Base" }
    for (let i = 0; i < 5; i++) deep = Object.create(deep) as object
    expect(readInheritedString(deep, "name")).toBe("Base")
    expect(readInheritedString(Object.create(deep) as object, "name")).toBeUndefined()
    expect(readInheritedString({ name: 1 }, "name")).toBeUndefined()
    expect(readInheritedString({}, "nope")).toBeUndefined()
    expect(readInheritedString(revoked(), "name")).toBeUndefined()
  })

  it("converts every kind of value to bounded JSON", () => {
    const c = new Collector()
    const self: Record<string, unknown> = {}
    self["self"] = self
    const out = toJsonRecord(
      {
        text: "a",
        nan: NaN,
        flag: false,
        big: 10n,
        symbol: Symbol("s"),
        gone: undefined,
        fn: noop,
        nothing: null,
        list: [undefined, { password: "p" }],
        self,
        constructor: "x",
      },
      pass(),
      c,
      "v",
      "root",
    )
    expect(out).toEqual({
      text: "a",
      nan: "NaN",
      flag: false,
      big: "10",
      symbol: "Symbol(s)",
      nothing: null,
      list: [null, { password: "[REDACTED]" }],
      self: { self: "[Circular]" },
    })
    expect(c.records).toEqual([
      { kind: "circular", where: "v" },
      { kind: "unsafe-key", where: "v" },
    ])
  })

  it("bounds metadata entries and array elements, and redacts array items by rule", () => {
    const c = new Collector()
    const policy = createRedactionPolicy({
      shouldRedact: ({ key, value }) => {
        if (value === "boom") throw new Error("rule")
        return key === "0"
      },
    })
    const out = toJsonRecord(
      { list: ["a", "boom", "c"], b: 1, c: 2 },
      newPass(resolveLimits({ maxMetadataEntries: 2 }), policy),
      c,
      "v",
      "root",
    )
    expect(out).toEqual({ list: ["[REDACTED]", "[REDACTED]"], b: 1 })
    expect(c.records).toEqual([
      { kind: "redaction-failed", where: "v" },
      { kind: "metadata-entries", where: "v", omitted: 1 },
    ])
  })

  it("returns no record for a scalar, an array or a function", () => {
    for (const value of ["s", 1, null, [1], noop])
      expect(toJsonRecord(value, pass(), new Collector(), "v", "root")).toBeUndefined()
  })

  it("records keys it cannot list or read", () => {
    const c = new Collector()
    expect(toJsonRecord(revoked(), pass(), c, "v", "root")).toEqual({})
    const trapped = new Proxy(
      { a: 1 },
      {
        getOwnPropertyDescriptor() {
          throw new Error("trap")
        },
      },
    )
    expect(toJsonRecord(trapped, pass(), c, "v", "root")).toEqual({})
    expect(c.records.map((r) => r.kind)).toContain("inspection-failed")
  })

  it("redacts before the final cut and never ends on half a surrogate pair", () => {
    const out = normalizeError(new Error(`ab😀 password=hunter2 ${"z".repeat(50)}`), {
      limits: { maxStringLength: 3 },
    })
    expect(out.diagnostics?.message).toBe("ab")
    expect(out.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.message" })
  })
})

describe("edges of the readers", () => {
  /** A policy whose extra pattern throws, so every redacted string is replaced whole. */
  const failing = () => {
    class Throwing extends RegExp {
      override [Symbol.replace](): string {
        throw new Error("pattern failed")
      }
    }
    return { ...createRedactionPolicy(), patterns: [new Throwing("x", "g")] }
  }

  it("replaces origin and snippet text whole when a redaction pattern fails", () => {
    expect(parseOrigin("    at run (/app/a.ts:1:2)", failing())).toEqual({
      file: "[REDACTED]",
      line: 1,
      column: 2,
      function: "[REDACTED]",
    })
    expect(extractSnippet("abc", 1, 2, failing())).toEqual({
      before: "[REDACTED]",
      at: "[REDACTED]",
      after: "[REDACTED]",
    })
  })

  it("treats an empty path as not sensitive", () => {
    expect(shouldRedactValue(DEFAULT_REDACTION, [], "v", noop)).toBe(false)
  })

  it("counts the properties left unread when the budget runs out", () => {
    const c = new Collector()
    expect(
      toJsonRecord({ a: 1, b: 2, c: 3 }, pass({ maxInspectedProperties: 1 }), c, "v", "r"),
    ).toEqual({ a: 1 })
    expect(c.records).toEqual([{ kind: "property-limit", omitted: 2 }])
  })

  it("has no diagnostics block when there is nothing to put in it", () => {
    expect(
      normalizeError({ stack: "no frames" }, { includeStack: false, diagnostics: "off" })
        .diagnostics,
    ).toBeUndefined()
    // Even then the thrown type is recorded.
    expect(
      normalizeError({ stack: "no frames" }, { includeStack: false }).diagnostics,
    ).toMatchObject({
      thrownType: "Error",
    })
  })
})
