import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  coreErrors,
  createParserRegistry,
  createRedactionPolicy,
  defineError,
  defineErrorCatalog,
  deserializeError,
  enrichError,
  resolveLimits,
  serializeError,
  stringifyError,
} from "../src/index.js"

const insufficient = defineError({
  namespace: "PAYMENT",
  code: "INSUFFICIENT_FUNDS",
  category: "payment",
  publicMessage: "The payment could not be completed.",
  troubleshooting: null,
  parameters: { amount: { type: "integer" } },
  retry: { retryable: false },
})
const catalog = defineErrorCatalog({
  namespace: "PAYMENT",
  errors: { INSUFFICIENT_FUNDS: insufficient },
})

describe("unknown fallback", () => {
  it.each([
    ["str", "boom"],
    ["num", 42],
    ["bool", true],
    ["sym", Symbol("s")],
    ["big", 10n],
    ["null", null],
    ["undef", undefined],
    ["obj", { a: 1 }],
    ["fn", () => 1],
  ])("%s becomes CORE.UNKNOWN with a safe public message", (_n, input) => {
    const e = normalizeError(input)
    expect(e.identity).toEqual({ namespace: "CORE", code: "CORE.UNKNOWN", version: 1 })
    expect(e.category).toBe("unknown")
    expect(e.public.message).toBe("An unexpected error occurred.")
    expect(e.retry.retryable).toBe("unknown")
  })
  it("never exposes the thrown value publicly", () => {
    const e = normalizeError(new Error("secret internal detail"))
    expect(JSON.stringify(e.public)).not.toContain("secret internal")
    expect(e.diagnostics?.message).toBe("secret internal detail")
  })
  it("is deterministic and does not mutate the input", () => {
    const input = Object.freeze(new Error("x"))
    expect(normalizeError(input, { includeStack: false })).toEqual(
      normalizeError(input, { includeStack: false }),
    )
  })
  it("does not classify by message, name or class", () => {
    class TimeoutError extends Error {
      override name = "TimeoutError"
    }
    const e = normalizeError(new TimeoutError("request timeout unauthorized payment failed"))
    expect(e.category).toBe("unknown")
  })
})

describe("definitions", () => {
  it("validates identity formats", () => {
    expect(() =>
      defineError({
        namespace: "bad",
        code: "X",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineError({
        namespace: "OK",
        code: "bad code",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineError({
        namespace: "OK",
        code: "X",
        category: "Nope" as never,
        publicMessage: "m",
        troubleshooting: null,
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineError({
        namespace: "OK",
        code: "X",
        category: "acme:billing",
        publicMessage: "m",
        troubleshooting: null,
      }),
    ).not.toThrow()
  })
  it("catalog enforces namespace and key", () => {
    expect(() =>
      defineErrorCatalog({ namespace: "AUTH", errors: { INSUFFICIENT_FUNDS: insufficient } }),
    ).toThrow()
    expect(() =>
      defineErrorCatalog({ namespace: "PAYMENT", errors: { WRONG: insufficient } }),
    ).toThrow()
    expect(() => defineErrorCatalog({ namespace: "PAYMENT", errors: { X: {} as never } })).toThrow()
  })
  it("duplicate registration is rejected, instances are isolated", () => {
    expect(() => createNormalizer({ definitions: [insufficient, insufficient] })).toThrow()
    const a = createNormalizer({ definitions: [catalog] })
    const b = createNormalizer()
    const err = insufficient.create()
    expect(a.normalize(err).identity.code).toBe("PAYMENT.INSUFFICIENT_FUNDS")
    expect(b.normalize(err).identity.code).toBe("CORE.UNKNOWN")
  })
  it("recognizes created errors and a registered string code, keeping only declared parameters", () => {
    const n = createNormalizer({ definitions: [catalog] })
    const e = n.normalize(
      insufficient.create({ parameters: { amount: 5, hidden: "x" }, details: { note: "ok" } }),
    )
    expect(e.category).toBe("payment")
    expect(e.public.parameters).toEqual({ amount: 5 })
    expect(e.diagnostics?.metadata).toMatchObject({ note: "ok" })
    expect(e.retry.retryable).toBe(false)
    expect(n.normalize({ code: "PAYMENT.INSUFFICIENT_FUNDS" }).identity.code).toBe(
      "PAYMENT.INSUFFICIENT_FUNDS",
    )
    expect(n.normalize({ code: "PAYMENT.NOPE" }).identity.code).toBe("CORE.UNKNOWN")
  })
  it("exposes deprecation", () => {
    const old = defineError({
      namespace: "OLD",
      code: "X",
      category: "unknown",
      publicMessage: "m",
      troubleshooting: null,
      deprecated: { since: "1.2.0", replacedBy: "NEW.X" },
    })
    const e = createNormalizer({ definitions: [old] }).normalize(old.create())
    expect(e.deprecated).toEqual({ since: "1.2.0", replacedBy: "NEW.X" })
  })
})

describe("causes and aggregates", () => {
  it("preserves a cause chain in order and stops at depth with a record", () => {
    let e: Error = new Error("0")
    for (let i = 1; i < 10; i++) e = new Error(String(i), { cause: e })
    const out = normalizeError(e)
    let depth = 0
    let node = out
    while (node.causes[0]) {
      node = node.causes[0]
      depth++
    }
    expect(depth).toBe(5)
    expect(node.truncated?.some((t) => t.kind === "cause-depth")).toBe(true)
    expect(out.diagnostics?.message).toBe("9")
    expect(out.causes[0]?.diagnostics?.message).toBe("8")
  })
  it("detects circular causes", () => {
    const a = new Error("a")
    const b = new Error("b", { cause: a })
    Object.defineProperty(a, "cause", { value: b })
    const out = normalizeError(a)
    expect(JSON.stringify(out)).toContain("circular")
  })
  it("keeps aggregate children separate from causes and bounds them", () => {
    const agg = new AggregateError(
      Array.from({ length: 80 }, (_, i) => new Error(`e${i}`)),
      "many",
    )
    const out = normalizeError(agg)
    expect(out.causes).toHaveLength(0)
    expect(out.aggregate?.errors).toHaveLength(50)
    expect(out.truncated?.some((t) => t.kind === "aggregate-count" && t.omitted === 30)).toBe(true)
  })
  it("caps total error nodes", () => {
    const out = createNormalizer({ limits: { maxErrorNodes: 5 } }).normalize(
      new AggregateError(Array.from({ length: 20 }, () => new Error("x"))),
    )
    expect(out.aggregate?.errors.length).toBe(4)
    expect(out.truncated?.some((t) => t.kind === "error-count")).toBe(true)
  })
})

describe("hostile input", () => {
  it("survives throwing getters, proxies and dangerous keys", () => {
    const getter = {
      get message(): string {
        throw new Error("trap")
      },
      code: "X",
    }
    expect(() => normalizeError(getter)).not.toThrow()
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("t")
        },
        getOwnPropertyDescriptor() {
          throw new Error("t")
        },
        get() {
          throw new Error("t")
        },
      },
    )
    const out = normalizeError(proxy)
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()
    expect(() => normalizeError(revoked.proxy)).not.toThrow()
    const evil = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"x":1},"message":"m","details":{"__proto__":{"p":1}}}',
    )
    normalizeError(evil)
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined()
  })
  it("does not call getters", () => {
    let called = false
    const o = {
      get message(): string {
        called = true
        return "m"
      },
    }
    normalizeError(o)
    expect(called).toBe(false)
  })
  it("bounds oversized strings and records it", () => {
    const out = normalizeError(new Error("x ".repeat(50_000)))
    expect(out.diagnostics?.message?.length).toBe(2000)
    expect(out.truncated?.some((t) => t.kind === "string-length")).toBe(true)
    // Length alone hides nothing: an unbroken run is shortened like any other text.
    const run = normalizeError(new Error("x".repeat(100_000)))
    expect(run.diagnostics?.message).toBe("x".repeat(2000))
    expect(run.truncated?.some((t) => t.kind === "incomplete-scan")).toBe(true)
  })
  it("handles deeply nested metadata without recursion failure", () => {
    let o: Record<string, unknown> = {}
    const root = o
    for (let i = 0; i < 100_000; i++) {
      const n = {}
      o["n"] = n
      o = n
    }
    const p = createParserRegistry([
      {
        id: "deep",
        priority: 1,
        contract: 1 as const,
        match: () => true,
        parse: () => ({ definition: coreErrors.UNKNOWN, details: root }),
      },
    ])
    const out = normalizeError("x", { parsers: p })
    expect(out.truncated?.some((t) => t.kind === "traversal-depth")).toBe(true)
  })
  it("rejects invalid limits", () => {
    for (const bad of [-1, 0, NaN, Infinity, 1.5, "3" as never])
      expect(() => resolveLimits({ maxStringLength: bad })).toThrow(TypeError)
    expect(() => resolveLimits({ nope: 1 } as never)).toThrow(TypeError)
  })
})

describe("redaction", () => {
  const secretProbe = {
    password: "hunter2",
    nested: { apiKey: "k-123", list: [{ token: "t-1" }] },
    ok: "fine",
    "Set-Cookie": "sid=1",
  }
  const parsers = createParserRegistry([
    {
      id: "p",
      priority: 1,
      contract: 1 as const,
      match: () => true,
      parse: () => ({
        definition: coreErrors.UNKNOWN,
        details: secretProbe,
        diagnostics: { metadata: secretProbe },
      }),
    },
  ])
  it("redacts nested and array keys in public and diagnostic data", () => {
    const text = JSON.stringify(normalizeError("x", { parsers }))
    for (const leaked of ["hunter2", "k-123", "t-1", "sid=1"]) expect(text).not.toContain(leaked)
    expect(text).toContain("fine")
  })
  it("redacts secrets inside free text", () => {
    const msg =
      "failed " +
      "postgres" +
      "://user:pa55@db.example.com/x Bearer abc.def-123 password=hunter2 card 4242 4242 4242 4242 sk_live_abcdefgh12345 eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.sig"
    const out = JSON.stringify(normalizeError(new Error(msg)))
    for (const leaked of ["pa55", "abc.def-123", "4242 4242", "sk_live_abcdefgh", "eyJzdWIi"])
      expect(out).not.toContain(leaked)
    expect(out).toContain("db.example.com")
  })
  it("does not redact non-card digit runs", () => {
    expect(JSON.stringify(normalizeError(new Error("order 1234567890123")))).toContain(
      "1234567890123",
    )
  })
  it("custom keys, paths and replacement add protection; a throwing rule redacts", () => {
    const redaction = createRedactionPolicy({
      keys: ["internalNote"],
      paths: ["diagnostics.metadata.a.*"],
      replacement: "<x>",
      shouldRedact: ({ key }) => {
        if (key === "boom") throw new Error("rule")
        return false
      },
    })
    const p = createParserRegistry([
      {
        id: "p",
        priority: 1,
        contract: 1 as const,
        match: () => true,
        parse: () => ({
          definition: coreErrors.UNKNOWN,
          details: { internalNote: "n", a: { b: "pathsecret" }, boom: "v", keep: "k" },
        }),
      },
    ])
    const out = normalizeError("x", { parsers: p, redaction })
    expect(out.diagnostics?.metadata).toMatchObject({
      internalNote: "<x>",
      a: { b: "<x>" },
      boom: "<x>",
      keep: "k",
    })
    expect(out.truncated?.some((t) => t.kind === "redaction-failed")).toBe(true)
  })
  it("a custom pattern that throws replaces the whole string", () => {
    class Throwing extends RegExp {
      override [Symbol.replace](): string {
        throw new Error("t")
      }
    }
    const bad = { ...createRedactionPolicy(), patterns: [new Throwing("x", "g")] }
    const out = normalizeError(new Error("visible x"), { redaction: bad })
    expect(out.diagnostics?.message).toBe("[REDACTED]")
  })
  it("baseline cannot be disabled by custom policy", () => {
    const out = normalizeError("x", { parsers, redaction: createRedactionPolicy({ keys: [] }) })
    expect(JSON.stringify(out)).not.toContain("hunter2")
  })
})

describe("parser registry", () => {
  const mk = (id: string, priority: number, code: string) => ({
    contract: 1 as const,
    id,
    priority,
    match: () => true,
    parse: () => ({
      definition: defineError({
        namespace: "T",
        code,
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
      }),
    }),
  })
  it("orders by priority then id, regardless of registration order", () => {
    const one = normalizeError("x", {
      parsers: [mk("b", 5, "B"), mk("a", 5, "A"), mk("c", 9, "C")],
    })
    const two = normalizeError("x", {
      parsers: [mk("a", 5, "A"), mk("c", 9, "C"), mk("b", 5, "B")],
    })
    expect(one.identity.code).toBe("T.C")
    expect(one).toEqual(two)
    expect(normalizeError("x", { parsers: [mk("b", 5, "B"), mk("a", 5, "A")] }).identity.code).toBe(
      "T.A",
    )
  })
  it("supports explicit selection, removal and duplicate detection", () => {
    const reg = createParserRegistry([mk("a", 1, "A"), mk("b", 9, "B")])
    expect(() => reg.register(mk("a", 1, "A"))).toThrow()
    expect(normalizeError("x", { parsers: reg, parser: "a" }).identity.code).toBe("T.A")
    expect(() => normalizeError("x", { parsers: reg, parser: "zzz" })).toThrow()
    reg.remove("b")
    expect(normalizeError("x", { parsers: reg }).identity.code).toBe("T.A")
  })
  it("isolates throwing, invalid and forged parser output and still falls back", () => {
    const failures: string[] = []
    const parsers = [
      {
        id: "throws",
        priority: 9,
        contract: 1 as const,
        match: () => true,
        parse: (): never => {
          throw new Error("x")
        },
      },
      {
        id: "matchthrows",
        priority: 8,
        contract: 1 as const,
        match: (): boolean => {
          throw new Error("x")
        },
        parse: () => undefined,
      },
      {
        id: "forged",
        priority: 7,
        contract: 1 as const,
        match: () => true,
        parse: () => ({
          definition: { identity: { namespace: "FAKE", code: "FAKE.X", version: 1 } } as never,
        }),
      },
    ]
    const out = createNormalizer({
      parsers,
      hooks: {
        onParserFailure: ({ parserId }) => {
          failures.push(parserId)
          throw new Error("hook")
        },
      },
    }).normalize("x")
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    expect(failures).toEqual(["throws", "matchthrows", "forged"])
    expect(out.truncated?.filter((t) => t.kind === "parser-failed")).toHaveLength(3)
  })
  it("enforces the parser execution limit", () => {
    const parsers = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      priority: i,
      contract: 1 as const,
      match: () => false,
      parse: () => undefined,
    }))
    const out = createNormalizer({ parsers, limits: { maxParserExecutions: 3 } }).normalize("x")
    expect(out.truncated?.some((t) => t.kind === "parser-limit")).toBe(true)
  })
  it("parser output cannot override the public message and passes limits", () => {
    const parsers = [
      {
        id: "p",
        priority: 1,
        contract: 1 as const,
        match: () => true,
        parse: () => ({
          definition: coreErrors.UNKNOWN,
          diagnostics: { message: "m ".repeat(5000) },
        }),
      },
    ]
    const out = normalizeError("x", { parsers })
    expect(out.public.message).toBe("An unexpected error occurred.")
    expect(out.diagnostics?.message?.length).toBe(2000)
  })
  it("a parser can supply causes and aggregate children", () => {
    const parsers = [
      {
        id: "p",
        priority: 1,
        contract: 1 as const,
        match: (i: unknown) => i === "go",
        parse: () => ({ definition: coreErrors.UNKNOWN, causes: ["c1"], aggregate: ["a1", "a2"] }),
      },
    ]
    const out = normalizeError("go", { parsers })
    expect(out.causes).toHaveLength(1)
    expect(out.aggregate?.errors).toHaveLength(2)
  })
})

describe("cancellation and retry", () => {
  it("recognizes ABORT_ERR by code, not message", () => {
    expect(normalizeError(Object.assign(new Error("x"), { code: "ABORT_ERR" })).category).toBe(
      "cancellation",
    )
    expect(normalizeError(new Error("operation was cancelled aborted")).category).toBe("unknown")
  })
  it("rejects invalid retry metadata from definitions", () => {
    expect(() =>
      defineError({
        namespace: "R",
        code: "X",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
        retry: { retryable: true, retryAfterMs: -1 },
      }),
    ).toThrow()
    expect(() =>
      defineError({
        namespace: "R",
        code: "X",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
        retry: { retryable: true, retryAfterMs: Infinity },
      }),
    ).toThrow()
  })
})

describe("context and enrichment", () => {
  it("never invents context and enrichment does not mutate or reclassify", () => {
    const base = normalizeError(new Error("x"))
    expect(base.context).toBeUndefined()
    const e = enrichError(base, { requestId: "r1", feature: "checkout" })
    expect(base.context).toBeUndefined()
    expect(e.identity).toBe(base.identity)
    expect(e.category).toBe(base.category)
    expect(e.context).toEqual({ requestId: "r1", feature: "checkout" })
  })
  it("existing context wins by default; replace and throw are explicit", () => {
    const e = enrichError(normalizeError("x"), { requestId: "r1" })
    expect(enrichError(e, { requestId: "r2" }).context?.requestId).toBe("r1")
    expect(enrichError(e, { requestId: "r2" }, { conflict: "replace" }).context?.requestId).toBe(
      "r2",
    )
    expect(() => enrichError(e, { requestId: "r2" }, { conflict: "throw" })).toThrow()
  })
  it("rejects malformed context and redacts secrets in it", () => {
    const e = normalizeError("x")
    expect(() => enrichError(e, { requestId: 5 } as never)).toThrow()
    expect(() => enrichError(e, { bogus: "x" } as never)).toThrow()
    expect(() => enrichError(e, { timestamp: "not a date" })).toThrow()
    expect(
      enrichError(e, { operation: "login jane@example.com" }).context?.operation,
    ).not.toContain("jane@example.com")
  })
  it("normalize accepts explicit root context", () => {
    expect(normalizeError("x", { context: { traceId: "t" } }).context).toEqual({ traceId: "t" })
  })
})

describe("hooks", () => {
  it("callback failures do not change the result", () => {
    const out = normalizeError("x", {
      hooks: {
        onNormalized: () => {
          throw new Error("no")
        },
      },
    })
    expect(out.identity.code).toBe("CORE.UNKNOWN")
  })
})

describe("serialization", () => {
  const n = createNormalizer({ definitions: [catalog] })
  const full = enrichError(
    n.normalize(
      Object.assign(
        insufficient.create({
          parameters: { amount: 3 },
          cause: new Error("db jane@x1y2.example.com"),
        }),
        {},
      ),
    ),
    { requestId: "r" },
  )
  it("public output excludes diagnostics; diagnostics need opt-in and stay redacted", () => {
    const pub = JSON.stringify(serializeError(full))
    expect(pub).not.toContain("diagnostics")
    const diag = JSON.stringify(serializeError(full, { diagnostics: true }))
    expect(diag).toContain("diagnostics")
    expect(diag).not.toContain("x1y2")
  })
  it("round-trips identity, causes, retry, context, aggregate", () => {
    const agg = n.normalize(
      new AggregateError([insufficient.create()], "g", { cause: new Error("c") }),
    )
    const wire = stringifyError(enrichError(agg, { correlationId: "c1" }), { diagnostics: true })
    const back = deserializeError(wire, { diagnostics: true, definitions: [catalog] })
    expect(back.ok).toBe(true)
    if (back.ok) {
      expect(back.error.aggregate?.errors[0]?.identity.code).toBe("PAYMENT.INSUFFICIENT_FUNDS")
      expect(back.error.aggregate?.errors[0]?.retry.retryable).toBe(false)
      expect(back.error.causes).toHaveLength(1)
      expect(back.error.context?.correlationId).toBe("c1")
      expect(JSON.parse(JSON.stringify(back.error))).toEqual(JSON.parse(wire))
    }
  })
  it("drops diagnostics on read unless allowed", () => {
    const wire = stringifyError(full, { diagnostics: true })
    const back = deserializeError(wire)
    expect(back.ok && back.error.diagnostics).toBeFalsy()
  })
  it("rejects unsupported versions explicitly", () => {
    const r = deserializeError({ ...JSON.parse(stringifyError(full)), schemaVersion: 99 })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.reason).toBe("unsupported-version")
      expect(r.error.identity.code).toBe("CORE.UNSUPPORTED_SCHEMA")
    }
  })
  it.each([
    ["not json", "{"],
    ["null", null],
    ["array", []],
    [
      "bad identity",
      { ...JSON.parse(stringifyError(full)), identity: { namespace: "x", code: "y", version: 1 } },
    ],
    ["bad category", { ...JSON.parse(stringifyError(full)), category: "Evil" }],
    ["bad retry", { ...JSON.parse(stringifyError(full)), retry: { retryable: "yes" } }],
    [
      "bad retryAfter",
      { ...JSON.parse(stringifyError(full)), retry: { retryable: true, retryAfterMs: -5 } },
    ],
    ["bad context", { ...JSON.parse(stringifyError(full)), context: { evil: "x" } }],
    ["no public message", { ...JSON.parse(stringifyError(full)), public: {} }],
    ["bad truncated kind", { ...JSON.parse(stringifyError(full)), truncated: [{ kind: "nope" }] }],
    ["causes not array", { ...JSON.parse(stringifyError(full)), causes: {} }],
  ])("rejects malformed payload: %s", (_n, payload) => {
    const r = deserializeError(payload)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.public.message).toBe("The error could not be read.")
  })
  it("bounds depth, count and size of untrusted payloads", () => {
    const leaf = JSON.parse(stringifyError(full))
    let deep = leaf
    for (let i = 0; i < 20; i++) deep = { ...leaf, causes: [deep] }
    expect(deserializeError(deep).ok).toBe(false)
    expect(deserializeError({ ...leaf, causes: Array.from({ length: 60 }, () => leaf) }).ok).toBe(
      false,
    )
    expect(deserializeError("x".repeat(70_000)).ok).toBe(false)
    expect(
      deserializeError(
        { ...leaf, public: { message: "m".repeat(70_000) } },
        { limits: { maxSerializedBytes: 1000, maxStringLength: 100000 } },
      ).ok,
    ).toBe(false)
  })
  it("deserialization cannot pollute prototypes and ignores unknown fields", () => {
    const payload = JSON.parse(stringifyError(full))
    payload.__proto__ = { polluted: true }
    payload.extra = "ignored"
    payload.diagnostics = { metadata: JSON.parse('{"__proto__":{"polluted":true},"ok":1}') }
    const r = deserializeError(JSON.stringify(payload))
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined()
    expect(r.ok && "extra" in r.error).toBe(false)
  })
  it("redacts again on serialize and read", () => {
    const forged = JSON.parse(stringifyError(full))
    forged.diagnostics = { metadata: { password: "leak1" } }
    expect(JSON.stringify(serializeError(forged))).not.toContain("leak1")
    expect(JSON.stringify(deserializeError(forged))).not.toContain("leak1")
  })
  it("serializing a malformed error throws TypeError; oversize output shrinks and says so", () => {
    expect(() => serializeError({} as never)).toThrow(TypeError)
    const withKids = n.normalize(
      new AggregateError(
        Array.from({ length: 30 }, () => new Error("y".repeat(1500))),
        "g",
      ),
    )
    const out = serializeError(withKids, {
      diagnostics: true,
      limits: { maxSerializedBytes: 3000 },
    })
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(3000)
    expect(out.truncated?.some((t) => t.kind === "output-size")).toBe(true)
  })
})

describe("fuzz", () => {
  it("never throws and always yields serializable output for random inputs", () => {
    let seed = 12345
    const rnd = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
    const atoms: unknown[] = [
      null,
      undefined,
      0,
      -0,
      NaN,
      Infinity,
      "",
      "x",
      "\ud800",
      1n,
      Symbol("s"),
      true,
      () => 1,
      new Date(NaN),
      new Map(),
      /x/,
      new Error("e"),
      Object.create(null),
    ]
    const gen = (d: number): unknown => {
      const r = rnd()
      if (d > 6 || r < 0.4) return atoms[Math.floor(rnd() * atoms.length)]
      if (r < 0.6) return Array.from({ length: Math.floor(rnd() * 5) }, () => gen(d + 1))
      const o: Record<string, unknown> = {}
      const keys = [
        "message",
        "cause",
        "errors",
        "code",
        "name",
        "stack",
        "__proto__",
        "constructor",
        "password",
        "identity",
        "x",
      ]
      for (let i = 0; i < Math.floor(rnd() * 6); i++)
        Object.defineProperty(o, keys[Math.floor(rnd() * keys.length)] ?? "x", {
          value: gen(d + 1),
          enumerable: true,
          configurable: true,
        })
      if (rnd() < 0.1) o["self"] = o
      return o
    }
    for (let i = 0; i < 1500; i++) {
      const out = normalizeError(gen(0))
      const wire = stringifyError(out, { diagnostics: true })
      expect(deserializeError(wire, { diagnostics: true }).ok).toBe(true)
    }
  })
})
