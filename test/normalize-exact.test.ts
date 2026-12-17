import { createNormalizer, normalizeError } from "./full.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  coreErrors,
  createRedactionPolicy,
  defineError,
  type ErrorParser,
  type NormalizedError,
  type NormalizeOptions,
  type ParserResult,
} from "../src/index.js"

const bad = <T = never>(value: unknown): T => value as T
const fixed = (result: Partial<ParserResult>, id = "exact.fixed"): ErrorParser => ({
  id,
  priority: 1,
  contract: 1 as const,
  match: (input) => input === "go",
  parse: () => ({ definition: coreErrors.TIMEOUT, ...result }),
})
const parsed = (result: Partial<ParserResult>, options: NormalizeOptions = {}): NormalizedError =>
  normalizeError("go", { parsers: [fixed(result)], ...options })
const define = (extra: Record<string, unknown> = {}) =>
  defineError(
    bad({
      namespace: "NX",
      code: "ONE",
      category: "runtime",
      publicMessage: "One.",
      troubleshooting: null,
      ...extra,
    }),
  )
const names = (count: number): string[] => Array.from({ length: count }, (_, i) => `g${i}`)
const GROUPS_MESSAGE = /^groups must be at most 10 names like "payments" or "payments:refunds"\.$/
const CONTEXT_MESSAGE = /^Invalid context: use only known string fields and an ISO timestamp\.$/

describe("native error brand", () => {
  const original = Object.getOwnPropertyDescriptor(Error, "isError")
  const stub = (value: unknown): void => {
    Object.defineProperty(Error, "isError", { value, configurable: true, writable: true })
  }
  afterEach(() => {
    if (original === undefined) Reflect.deleteProperty(Error, "isError")
    else Object.defineProperty(Error, "isError", original)
  })
  const metadata = (input: unknown) => ({ ...normalizeError(input).diagnostics?.metadata })

  // Only the probe is answered for, since the test runner asks about its own values too.
  const probe = {}
  const answer = (check: () => unknown): void => {
    stub((value: unknown) => (value === probe ? check() : false))
  }

  it("takes the brand from Error.isError, called on Error", () => {
    const selves: unknown[] = []
    stub(function (this: unknown, value: unknown) {
      if (value !== probe) return false
      selves.push(this)
      return true
    })
    expect(metadata(probe)).toEqual({})
    expect(selves).toHaveLength(1)
    expect(selves[0]).toBe(Error)
    expect(metadata({})).toEqual({ thrownType: "object" })
  })

  it.each([
    ["a truthy answer", () => "yes"],
    [
      "a throwing check",
      () => {
        throw new Error("no")
      },
    ],
  ])("brands nothing with %s", (_label, check) => {
    answer(check)
    expect(metadata(probe)).toEqual({ thrownType: "object" })
  })

  it("brands nothing without Error.isError", () => {
    stub(undefined)
    expect(metadata(probe)).toEqual({ thrownType: "object" })
  })

  it("reads a native-looking stack getter only on a branded error", () => {
    const read = vi.fn(() => "Error: m\n    at /app/a.ts:1:2")
    const target = Object.defineProperty({ message: "m" }, "stack", { get: read.bind(null) })
    stub(() => false)
    expect(normalizeError(target).diagnostics?.stack).toBeUndefined()
    expect(read).not.toHaveBeenCalled()
    stub((value: unknown) => value === target)
    expect(normalizeError(target).diagnostics?.stack).toBe("Error: m\n    at /app/a.ts:1:2")
  })
})

describe("group options", () => {
  it("accepts exactly 10 groups and rejects 11", () => {
    expect(normalizeError("x", { groups: names(10) }).groups).toEqual(names(10))
    expect(() => createNormalizer({ groups: names(11) })).toThrow(GROUPS_MESSAGE)
  })
  it("rejects one bad name among good ones", () => {
    expect(() => createNormalizer({ groups: ["ok", "Not Ok"] })).toThrow(GROUPS_MESSAGE)
  })
  it("keeps at most 10 of the definition's and the consumer's groups", () => {
    const definition = define({ groups: names(10) })
    const out = createNormalizer({ definitions: [definition], groups: ["extra"] }).normalize(
      definition.create(),
    )
    expect(out.groups).toEqual(names(10))
  })
  it.each([
    [
      "throws",
      () => {
        throw new Error("no")
      },
    ],
    ["returns no array", () => undefined],
  ])("keeps the definition's groups when the function %s", (_label, groups) => {
    const definition = define({ groups: ["own"] })
    const out = createNormalizer({ definitions: [definition], groups: bad(groups) }).normalize(
      definition.create(),
    )
    expect(out.groups).toEqual(["own"])
  })
  it("adds no group to the fallback for an input that cannot be inspected", () => {
    const redaction = {
      ...createRedactionPolicy(),
      get replacement(): string {
        throw new Error("no")
      },
    }
    const out = normalizeError(new Error("boom"), { redaction })
    expect(out.truncated).toEqual([{ kind: "inspection-failed" }])
    expect(out.groups).toEqual([])
  })
})

describe("optional fields of the result", () => {
  it("leaves absent ones out", () => {
    const out = normalizeError("x", { diagnostics: "off" })
    expect(Object.keys(out)).not.toContain("diagnostics")
    expect(Object.keys(out.retry)).toEqual(["retryable"])
  })
  it("keeps the retry fields that are set", () => {
    const retry = { retryable: true, retryAfterMs: 0, reason: "busy" } as const
    expect(parsed({ retry }).retry).toStrictEqual(retry)
  })
})

describe("context and hooks", () => {
  it("throws the exact message for an invalid context", () => {
    expect(() => normalizeError("x", { context: bad({ nope: "1" }) })).toThrow(CONTEXT_MESSAGE)
  })
  it("calls onParserFailure on the hooks object with the parser id", () => {
    const seen: unknown[] = []
    const hooks = {
      onParserFailure(this: unknown, info: unknown): void {
        seen.push({ self: this === hooks, info })
      },
    }
    parsed({ definition: bad("nope") }, { hooks })
    expect(seen).toEqual([{ self: true, info: { parserId: "exact.fixed" } }])
  })
  it.each(["onParserFailure", "onNormalized"])("takes the rejection of an async %s", (name) => {
    const then = vi.fn()
    parsed({ definition: bad("nope") }, { hooks: bad({ [name]: () => ({ then }) }) })
    expect(then).toHaveBeenCalledTimes(1)
  })
})

describe("parser output", () => {
  const failed = [{ kind: "parser-failed", where: "exact.fixed" }]
  it.each([
    ["null", null],
    ["a number", 5],
  ])("rejects a result that is %s", (_label, value) => {
    const parser: ErrorParser = { ...fixed({}), parse: () => bad(value) }
    expect(normalizeError("go", { parsers: [parser] }).truncated).toEqual(failed)
  })
  it.each([
    ["a string", "text"],
    ["a number", 5],
    ["null", null],
  ])("rejects diagnostics that are %s", (_label, diagnostics) => {
    expect(parsed({ diagnostics: bad(diagnostics) }).truncated).toEqual(failed)
  })
  it.each([
    ["null", [null]],
    ["a string", ["x"]],
    ["a record and null", [{ kind: "circular" }, null]],
    ["no array", "x"],
  ])("rejects truncations holding %s", (_label, truncations) => {
    const out = parsed({ truncations: bad(truncations) })
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    expect(out.truncated).toEqual(failed)
  })
  it("keeps a valid truncation record", () => {
    const truncations = [{ kind: "circular", where: "here" }] as const
    expect(parsed({ truncations }).truncated).toEqual(truncations)
  })
  it("runs no more parsers than the limit", () => {
    const match = vi.fn(() => false)
    const parsers = [
      { ...fixed({}, "a.first"), match: () => false },
      { ...fixed({}, "b.second"), match },
    ]
    const out = normalizeError("go", { parsers, limits: { maxParserExecutions: 1 } })
    expect(match).not.toHaveBeenCalled()
    expect(out.truncated).toEqual([{ kind: "parser-limit" }])
  })
})

describe("built-in recognition", () => {
  const code = (input: unknown): string => normalizeError(input).identity.code
  it("falls back to the code when the identity is not registered", () => {
    const identity = { namespace: "NOPE", code: "NOPE.X", version: 1 }
    expect(code({ identity, code: "CORE.TIMEOUT" })).toBe("CORE.TIMEOUT")
  })
  it("ignores a version that is not a number", () => {
    expect(code({ code: "CORE.TIMEOUT", version: "1" })).toBe("CORE.TIMEOUT")
    expect(code({ code: "CORE.TIMEOUT", version: 2 })).toBe("CORE.UNKNOWN")
  })
  it("recognizes nothing from a code that is not a string", () => {
    expect(code({ code: 42 })).toBe("CORE.UNKNOWN")
    expect(code({ code: ["CORE.TIMEOUT"] })).toBe("CORE.UNKNOWN")
  })
  it("carries the input's fix text", () => {
    expect(normalizeError({ code: "CORE.TIMEOUT", fix: "do x" }).diagnostics?.fix).toBe("do x")
  })
  it("uses the definition's fix when the input's is not a string", () => {
    const definition = define({ developerFix: "own fix" })
    const out = createNormalizer({ definitions: [definition] }).normalize({
      code: "NX.ONE",
      fix: 5,
    })
    expect(out.diagnostics?.fix).toBe("own fix")
  })
})

describe("thrown values that are not objects", () => {
  it("treats a function as a value, not as an object", () => {
    const fn = Object.assign(() => 1, { message: "m", cause: "c" })
    const out = normalizeError(fn)
    expect(out.diagnostics?.message).toBeUndefined()
    expect({ ...out.diagnostics?.metadata }).toEqual({ thrownType: "function" })
    expect(out.causes).toEqual([])
  })
  it.each([
    ["text", "text"],
    [5, "5"],
    [10n, "10"],
    [Symbol("s"), "Symbol(s)"],
    [false, "false"],
  ])("shows %s as its own text", (input, message) => {
    expect(normalizeError(input).diagnostics?.message).toBe(message)
  })
  it.each([null, undefined])("has no message for %s", (input) => {
    expect(normalizeError(input).diagnostics?.message).toBeUndefined()
  })
})

describe("names and metadata", () => {
  const metadata = (out: NormalizedError) => ({ ...out.diagnostics?.metadata })
  it("adds a name only for a value that looks like an error", () => {
    expect(metadata(normalizeError({ name: "N" }))).toEqual({ thrownType: "object" })
    expect(metadata(normalizeError({ name: "N", message: "m" }))).toEqual({ errorName: "N" })
    expect(metadata(normalizeError({ name: 5, message: "m" }))).toEqual({})
  })
  it("records what it cut from the metadata", () => {
    const out = parsed(
      { diagnostics: { metadata: { a: 1, b: 2 } } },
      { limits: { maxMetadataEntries: 1 } },
    )
    expect(out.truncated).toEqual([
      { kind: "metadata-entries", where: "diagnostics.metadata", omitted: 1 },
    ])
  })
  it("records a shortened error name", () => {
    const out = normalizeError(
      { name: "LongName", message: "m" },
      { limits: { maxStringLength: 4 } },
    )
    expect(out.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.metadata" })
  })
})

describe("where a value was cut", () => {
  const limits = { maxStringLength: 4 }
  it.each(["source", "provider", "originalCode", "fix"])("names diagnostics.%s", (key) => {
    const out = parsed({ diagnostics: { [key]: "abcdef" } }, { limits })
    expect(out.truncated).toContainEqual({ kind: "string-length", where: `diagnostics.${key}` })
  })
  it("names diagnostics.docs", () => {
    const definition = define({ docs: "https://docs.test/x" })
    const out = createNormalizer({ definitions: [definition], limits }).normalize({
      code: "NX.ONE",
    })
    expect(out.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.docs" })
  })
  it("names diagnostics.stack", () => {
    const out = normalizeError({ stack: "abcdefgh" }, { limits })
    expect(out.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.stack" })
  })
  it("names public.parameters", () => {
    const definition = define({ parameters: { id: { type: "text", reason: "test" } } })
    const out = parsed({ definition, parameters: { id: "abcdef" } }, { limits })
    expect(out.truncated).toEqual([{ kind: "string-length", where: "public.parameters" }])
  })
  it("publishes a declared parameter as given, whatever a redaction path says", () => {
    const definition = define({ parameters: { id: { type: "text", reason: "test" } } })
    const redaction = createRedactionPolicy({ paths: ["public.parameters.id"] })
    const out = parsed({ definition, parameters: { id: "abc" } }, { redaction })
    expect({ ...out.public.parameters }).toEqual({ id: "abc" })
  })
})

describe("the origin of a stack", () => {
  const originOf = (stack: string, message?: unknown) =>
    normalizeError({ stack, message }).diagnostics?.origin
  const evil = "x\n    at fake (/evil.ts:9:9)"
  it.each([
    ["after a name", `Error: ${evil}`],
    ["alone", evil],
    ["before a newline", `Error: ${evil}\n`],
  ])("ignores a frame inside the message %s", (_label, stack) => {
    expect(originOf(stack, evil)).toBeUndefined()
  })
  it("keeps a frame when the message only happens to match inside it", () => {
    expect(originOf("f@/app/a.js:1:2", "a.js:1:2")?.file).toBe("/app/a.js")
  })
  it("does not turn a message that is not a string into text", () => {
    const toString = vi.fn(() => "Error")
    normalizeError({ stack: "Error: x\n    at /a.ts:1:2", message: { toString } })
    expect(toString).not.toHaveBeenCalled()
  })
  it("reads exactly the first 20000 characters after the message", () => {
    const frame = "\n    at /app/a.ts:2:34"
    const at = (length: number) => originOf("x".repeat(length - frame.length) + frame)
    expect(at(20_000)?.column).toBe(34)
    expect(at(20_001)?.column).toBe(3)
  })
})

describe("relations", () => {
  const messages = (errors: readonly NormalizedError[] | undefined) =>
    errors?.map((e) => e.diagnostics?.message)
  const limits = { maxAggregateErrors: 2 }

  it.each(["causes", "aggregate"] as const)("caps and records parser %s", (key) => {
    const out = parsed({ [key]: ["a", "b", "c"] }, { limits })
    expect(messages(key === "causes" ? out.causes : out.aggregate?.errors)).toEqual(["a", "b"])
    expect(out.truncated).toEqual([{ kind: "aggregate-count", where: key, omitted: 1 }])
  })
  it.each(["causes", "aggregate"] as const)("runs no getter in parser %s", (key) => {
    const get = vi.fn(() => "secret")
    const items = Object.defineProperty(["a"], 0, { get })
    parsed({ [key]: items })
    expect(get).not.toHaveBeenCalled()
  })
  it("adds no child for a parser array that cannot be read", () => {
    const causes = new Proxy(["a"], {
      getOwnPropertyDescriptor() {
        throw new Error("no")
      },
    })
    const out = parsed({ causes })
    expect(out.causes).toEqual([])
    expect(out.truncated).toEqual([{ kind: "inspection-failed", where: "causes" }])
  })
  it("caps and records the errors of an aggregate error", () => {
    const out = normalizeError(new AggregateError(["a", "b", "c"], "m"), { limits })
    expect(messages(out.aggregate?.errors)).toEqual(["a", "b"])
    expect(out.truncated).toEqual([{ kind: "aggregate-count", where: "aggregate", omitted: 1 }])
  })
  it("follows cause and errors only on a value that looks like an error", () => {
    const out = normalizeError({ cause: "c", errors: ["e"] })
    expect(out.causes).toEqual([])
    expect(out.aggregate).toBeUndefined()
  })
  it("adds no cause when the cause is undefined", () => {
    expect(normalizeError({ message: "m", cause: undefined }).causes).toEqual([])
  })
  it("normalizes a shared cause each time without calling it circular", () => {
    const shared = new Error("shared")
    const out = normalizeError(new AggregateError([shared, shared], "m"))
    expect(messages(out.aggregate?.errors)).toEqual(["shared", "shared"])
    expect(out.truncated).toBeUndefined()
  })
  it("records no depth cut for a node at the limit without children", () => {
    const out = normalizeError(new Error("a", { cause: new Error("b") }), {
      limits: { maxCauseDepth: 1 },
    })
    expect(out.causes[0]?.truncated).toBeUndefined()
  })
})
