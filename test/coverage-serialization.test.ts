import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createRedactionPolicy,
  defineError,
  deserializeError,
  enrichError,
  fail,
  READABLE_SCHEMA_VERSIONS,
  serializeError,
  stringifyError,
  WRITTEN_SCHEMA_VERSION,
  type NormalizedError,
} from "../src/index.js"

const retired = defineError({
  namespace: "COV",
  code: "RETIRED",
  category: "payment",
  publicMessage: "It could not be done.",
  troubleshooting: { text: "Try another card.", action: "use-another-method" },
  parameters: { amount: { type: "integer" } },
  retry: { retryable: true, retryAfterMs: 500, reason: "busy" },
  deprecated: { since: "2.0.0", replacedBy: "COV.NEW" },
})

const base = normalizeError(new Error("boom"), { includeStack: false })

/** A valid payload as a plain mutable object, with `patch` merged over it. */
function payload(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...(JSON.parse(stringifyError(base)) as Record<string, unknown>), ...patch }
}
function withPublic(patch: Record<string, unknown>): Record<string, unknown> {
  return payload({ public: { ...(payload()["public"] as object), ...patch } })
}
function rejection(input: unknown, options?: Parameters<typeof deserializeError>[1]) {
  const r = deserializeError(input, options)
  if (r.ok) throw new Error("expected rejection")
  return {
    reason: r.reason,
    code: r.error.identity.code,
    detail: r.error.diagnostics?.message,
  }
}
const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value))

describe("schema versions", () => {
  it("writes a version it can read", () => {
    expect(READABLE_SCHEMA_VERSIONS).toEqual([1])
    expect(WRITTEN_SCHEMA_VERSION).toBe(1)
    expect(Object.isFrozen(READABLE_SCHEMA_VERSIONS)).toBe(true)
    expect(serializeError(base).schemaVersion).toBe(WRITTEN_SCHEMA_VERSION)
  })
  it.each([[undefined], ["1"], [1.5]])("rejects a schemaVersion of %s as invalid", (version) => {
    expect(rejection(payload({ schemaVersion: version }))).toEqual({
      reason: "invalid",
      code: "CORE.DESERIALIZATION_FAILED",
      detail: "schemaVersion must be an integer",
    })
  })
})

describe("full round trip of every optional field", () => {
  const definitions = [retired]
  const source = enrichError(
    createNormalizer({ definitions, groups: ["billing"] }).normalize(
      retired.create({
        parameters: { amount: 7 },
        details: { field: "card", list: [1, true, null] },
        metadata: { attempt: 2 },
        fix: "Rotate the key.",
        cause: new Error("inner"),
      }),
    ),
    { requestId: "r-1", timestamp: "2026-01-02T03:04:05Z" },
  )

  it("keeps retry, deprecation, troubleshooting, groups, context and public records", () => {
    const r = deserializeError(stringifyError(source, { diagnostics: true }), {
      diagnostics: true,
      definitions,
    })
    if (!r.ok) throw new Error(r.error.diagnostics?.message)
    const e = r.error
    expect(e.retry).toEqual({ retryable: true, retryAfterMs: 500, reason: "busy" })
    expect(e.deprecated).toEqual({ since: "2.0.0", replacedBy: "COV.NEW" })
    expect(e.public.troubleshooting).toEqual({
      id: "cov.retired.troubleshooting",
      action: "use-another-method",
    })
    expect(e.public.parameters).toEqual({ amount: 7 })
    expect(e.groups).toEqual(["billing"])
    expect(e.context).toEqual({ requestId: "r-1", timestamp: "2026-01-02T03:04:05Z" })
    expect(e.diagnostics?.fix).toBe("Rotate the key.")
    expect(e.diagnostics?.metadata).toEqual({
      field: "card",
      list: [1, true, null],
      attempt: 2,
      errorName: "Error",
    })
    expect(e.diagnostics?.origin?.file).toContain("coverage-serialization")
    expect(e.causes[0]?.diagnostics?.message).toBe("inner")
    expect(Object.isFrozen(e)).toBe(true)
    expect(Object.isFrozen(e.retry)).toBe(true)
    expect(Object.isFrozen(e.identity)).toBe(true)
  })

  it("reads provider, source, originalCode, docs and snippet diagnostics", () => {
    const diagnostics = {
      message: "m",
      source: "parser",
      provider: "stripe",
      originalCode: "card_declined",
      docs: "https://example.test/docs",
      origin: { file: "/app/a.ts", line: 3, column: 4 },
      snippet: { before: "a", at: "b", after: "c" },
      unknownField: "dropped",
    }
    const out = serializeError({ ...base, diagnostics } as NormalizedError, { diagnostics: true })
    expect(out.diagnostics).toEqual({
      message: "m",
      source: "parser",
      provider: "stripe",
      originalCode: "card_declined",
      docs: "https://example.test/docs",
      origin: { file: "/app/a.ts", line: 3, column: 4 },
      snippet: { before: "a", at: "b", after: "c" },
    })
  })

  it("reads deprecation without a replacement and merges payload truncation records", () => {
    const out = serializeError({
      ...base,
      deprecated: { since: "1.0.0" },
      truncated: [
        { kind: "circular", where: "causes" },
        { kind: "cause-depth", omitted: 0 },
      ],
    })
    expect(out.deprecated).toEqual({ since: "1.0.0" })
    expect(out.truncated).toEqual([
      { kind: "circular", where: "causes" },
      { kind: "cause-depth", omitted: 0 },
    ])
  })

  it("adds what reading itself had to cut to the payload records, without duplicates", () => {
    const long = { ...base, diagnostics: { message: "x".repeat(30) } }
    const options = { diagnostics: true, limits: { maxStringLength: 20 } }
    const once = serializeError(long, options)
    expect(once.diagnostics?.message).toBe("x".repeat(20))
    expect(once.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.message" })
    const twice = serializeError({ ...once, diagnostics: { message: "x".repeat(30) } }, options)
    expect(twice.truncated?.filter((t) => t.where === "diagnostics.message")).toHaveLength(1)
  })

  it("applies the given redaction policy while rebuilding", () => {
    const redaction = createRedactionPolicy({ patterns: [/ORDER-\d+/], replacement: "<hidden>" })
    const out = serializeError(
      { ...base, diagnostics: { message: "Order ORDER-99 failed." } },
      { redaction, diagnostics: true },
    )
    expect(out.diagnostics?.message).toBe("Order <hidden> failed.")
  })
})

describe("malformed payloads say which part is wrong", () => {
  const frame = { file: "/a.ts", line: 1, column: 1 }
  const snippet = { before: "", at: "x", after: "" }
  const record = (truncated: unknown): Record<string, unknown> => payload({ truncated })

  it.each<[string, unknown, string]>([
    ["number", 5, "error must be an object"],
    ["function", () => 1, "error must be an object"],
    ["bad level", payload({ level: "loud" }), "level is malformed"],
    ["groups not array", payload({ groups: "a" }), "groups is malformed"],
    ["group name", payload({ groups: ["Not A Group"] }), "groups is malformed"],
    [
      "too many groups",
      payload({ groups: Array.from({ length: 11 }, (_, i) => `g${i}`) }),
      "groups is malformed",
    ],
    ["public missing", payload({ public: undefined }), "public is required"],
    ["public scalar", payload({ public: "x" }), "public is required"],
    ["message missing", withPublic({ message: undefined }), "public.message is required"],
    ["message empty", withPublic({ message: "" }), "public.message is required"],
    ["message number", withPublic({ message: 3 }), "public.message must be a string"],
    ["messageId", withPublic({ messageId: " padded " }), "public.messageId is malformed"],
    [
      "troubleshooting scalar",
      withPublic({ troubleshooting: "retry" }),
      "public.troubleshooting must be an object",
    ],
    [
      "troubleshooting action",
      withPublic({ troubleshooting: { id: "a.b", action: "panic" } }),
      "public.troubleshooting is malformed",
    ],
    [
      "troubleshooting id",
      withPublic({ troubleshooting: { id: "", action: "retry" } }),
      "public.troubleshooting is malformed",
    ],
    ["parameters", withPublic({ parameters: [1] }), "public.parameters must be an object"],
    ["diagnostics", payload({ diagnostics: 1 }), "diagnostics must be an object"],
    [
      "origin scalar",
      payload({ diagnostics: { origin: "x" } }),
      "diagnostics.origin must be an object",
    ],
    [
      "origin line",
      payload({ diagnostics: { origin: { ...frame, line: 0 } } }),
      "diagnostics.origin is malformed",
    ],
    [
      "origin column",
      payload({ diagnostics: { origin: { ...frame, column: "1" } } }),
      "diagnostics.origin is malformed",
    ],
    [
      "origin file",
      payload({ diagnostics: { origin: { line: 1, column: 1 } } }),
      "diagnostics.origin.file is required",
    ],
    [
      "snippet scalar",
      payload({ diagnostics: { snippet: null } }),
      "diagnostics.snippet must be an object",
    ],
    [
      "snippet field",
      payload({ diagnostics: { snippet: { ...snippet, after: undefined } } }),
      "diagnostics.snippet.after is required",
    ],
    [
      "diagnostic text",
      payload({ diagnostics: { stack: 4 } }),
      "diagnostics.stack must be a string",
    ],
    [
      "metadata",
      payload({ diagnostics: { metadata: [1] } }),
      "diagnostics.metadata must be an object",
    ],
    ["deprecated scalar", payload({ deprecated: true }), "deprecated must be an object"],
    ["deprecated since", payload({ deprecated: {} }), "deprecated.since is required"],
    ["context", payload({ context: undefined }), "context is malformed"],
    ["causes object", payload({ causes: {} }), "causes must be an array"],
    ["aggregate scalar", payload({ aggregate: 1 }), "aggregate must be an object"],
    ["aggregate errors", payload({ aggregate: {} }), "errors must be an array"],
    ["truncated object", record({}), "truncated must be an array"],
    ["truncated entry", record([1]), "truncated entries must be objects"],
    ["truncated kind", record([{ kind: 1 }]), "truncated kind is unknown"],
    [
      "truncated where",
      record([{ kind: "circular", where: 1 }]),
      "truncated.where must be a string",
    ],
    [
      "truncated omitted",
      record([{ kind: "circular", omitted: -1 }]),
      "truncated.omitted is malformed",
    ],
  ])("%s", (_name, input, detail) => {
    expect(rejection(input, { diagnostics: true })).toEqual({
      reason: "invalid",
      code: "CORE.DESERIALIZATION_FAILED",
      detail,
    })
  })

  it("limits how many children and how many errors in total are read", () => {
    const leaf = payload()
    const two = payload({ causes: [leaf, leaf] })
    expect(rejection(two, { limits: { maxAggregateErrors: 1 } }).detail).toBe(
      "causes has too many entries",
    )
    expect(rejection(two, { limits: { maxErrorNodes: 2 } }).detail).toBe("too many errors")
    expect(deserializeError(two, { limits: { maxErrorNodes: 3 } }).ok).toBe(true)
    const chain = payload({ causes: [payload({ causes: [leaf] })] })
    expect(rejection(chain, { limits: { maxCauseDepth: 1 } }).detail).toBe("nesting is too deep")
    expect(deserializeError(chain, { limits: { maxCauseDepth: 2 } }).ok).toBe(true)
  })

  it("reports a payload that makes the reader itself fail without leaking why", () => {
    const hostile = payload({
      identity: {
        get namespace(): string {
          throw new Error("secret reason")
        },
      },
    })
    expect(rejection(hostile)).toEqual({
      reason: "invalid",
      code: "CORE.DESERIALIZATION_FAILED",
      detail: "identity is malformed",
    })
  })

  it("reads an object it cannot list keys of as an invalid payload", () => {
    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    expect(rejection(proxy).detail).toBe("schemaVersion must be an integer")
  })

  it("passes a non-validation failure through serializeError instead of relabelling it", () => {
    const broken = { ...createRedactionPolicy(), patterns: undefined } as never
    const read = () => serializeError(base, { redaction: broken, diagnostics: true })
    expect(read).toThrow(TypeError)
    expect(read).not.toThrow(/Cannot serialize/)
  })

  it("names the reason and keeps the cause when serializeError refuses", () => {
    let thrown: unknown
    try {
      stringifyError({ ...base, level: "loud" } as never)
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(TypeError)
    expect((thrown as Error).message).toBe("Cannot serialize: level is malformed.")
    expect((thrown as Error).cause).toBeInstanceOf(Error)
  })
})

describe("byte limits", () => {
  it.each([
    ["ascii", "a"],
    ["two byte", "é"],
    ["three byte", "€"],
    ["surrogate pair", "😀"],
    ["lone high surrogate", "\ud800"],
    ["high surrogate before a plain letter", "\ud800a"],
  ])("counts %s text as UTF-8 bytes", (_name, piece) => {
    const value = payload({ diagnostics: { message: "MARK" } })
    // Put the characters into the text unescaped, as a foreign writer might.
    const text = JSON.stringify(value).replace("MARK", () => piece.repeat(50))
    const size = Buffer.byteLength(text)
    const within = deserializeError(text, {
      diagnostics: true,
      limits: { maxSerializedBytes: size + 400 },
    })
    expect(within.ok && within.error.diagnostics?.message).toBe(piece.repeat(50))
    expect(rejection(text, { limits: { maxSerializedBytes: size - 1 } })).toEqual({
      reason: "too-large",
      code: "CORE.DESERIALIZATION_FAILED",
      detail: "payload exceeds maxSerializedBytes",
    })
  })

  it("rejects an object whose rebuilt form is over the limit", () => {
    expect(rejection(payload(), { limits: { maxSerializedBytes: 10 } })).toEqual({
      reason: "too-large",
      code: "CORE.DESERIALIZATION_FAILED",
      detail: "payload exceeds maxSerializedBytes",
    })
  })

  it("reports text that is not JSON without echoing it", () => {
    const r = deserializeError("password=hunter2 {")
    expect(!r.ok && r.reason).toBe("invalid-json")
    expect(JSON.stringify(r)).not.toContain("hunter2")
  })
})

describe("shrinking to fit maxSerializedBytes", () => {
  const blob = { type: "text", reason: "test", maxLength: 600 } as const
  const long = { namespace: "COV", category: "runtime" as const, publicMessage: "m".repeat(400) }
  const built = (troubleshooting: { text: string; action: "retry-later" } | null) =>
    fail(
      defineError({
        ...long,
        code: "LONG",
        messageId: "core.unknown",
        parameters: { blob },
        troubleshooting: troubleshooting && {
          ...troubleshooting,
          id: "core.unknown.troubleshooting",
        },
      }),
      { parameters: { blob: "d".repeat(600) } },
    )[1].public
  const big: NormalizedError = {
    ...base,
    public: built({ text: "Later.", action: "retry-later" }),
    diagnostics: { message: "g".repeat(800) },
    context: { requestId: "c".repeat(300) },
    causes: [{ ...base, public: { ...base.public, message: "k".repeat(500) } }],
    aggregate: { errors: [base] },
  }
  const shrink = (maxSerializedBytes: number) =>
    serializeError(big, { diagnostics: true, limits: { maxSerializedBytes } })
  const full = shrink(1_000_000)

  it("leaves an error that fits exactly untouched", () => {
    expect(shrink(bytes(full))).toEqual(full)
    expect(full.truncated).toBeUndefined()
  })

  const noDiagnostics = shrink(bytes(full) - 1)
  it("first drops the diagnostics and says so", () => {
    expect(noDiagnostics.diagnostics).toBeUndefined()
    expect(noDiagnostics.causes).toHaveLength(1)
    expect(noDiagnostics.aggregate?.errors).toHaveLength(1)
    expect(noDiagnostics.truncated).toEqual([{ kind: "output-size" }])
  })

  const flat = shrink(bytes(noDiagnostics) - 1)
  it("then drops causes and aggregate, keeping the context", () => {
    expect(flat.causes).toEqual([])
    expect("aggregate" in flat).toBe(false)
    expect(flat.context?.requestId).toBe("c".repeat(300))
    expect(flat.public.parameters).toEqual({ blob: "d".repeat(600) })
    expect(bytes(flat)).toBeLessThan(bytes(noDiagnostics))
  })

  it("finally keeps only a cut message, message id and next step", () => {
    const minimal = shrink(bytes(flat) - 1)
    expect("context" in minimal).toBe(false)
    expect(minimal.public).toEqual({
      message: "m".repeat(200),
      messageId: "core.unknown",
      troubleshooting: { id: "core.unknown.troubleshooting", action: "retry-later" },
    })
    expect(minimal.identity.code).toBe("CORE.UNKNOWN")
    expect(minimal.truncated).toEqual([{ kind: "output-size" }])
  })

  it("keeps a minimal public block without troubleshooting when there was none", () => {
    const pub = built(null)
    const minimal = serializeError(
      { ...big, public: pub, truncated: [{ kind: "circular" }] },
      { limits: { maxSerializedBytes: 500 } },
    )
    expect(minimal.public).toEqual({ message: "m".repeat(200), messageId: "core.unknown" })
    expect(minimal.truncated).toEqual([{ kind: "circular" }, { kind: "output-size" }])
  })
})
