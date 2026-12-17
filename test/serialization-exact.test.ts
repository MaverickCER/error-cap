import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createRedactionPolicy,
  defineError,
  fail,
  deserializeError,
  serializeError,
  stringifyError,
  type NormalizedError,
  type SerializeOptions,
} from "../src/index.js"

const base = serializeError(normalizeError(new Error("boom"), { includeStack: false }))
const frame = { file: "/a.ts", line: 1, column: 1 }
const snippet = { before: "b", at: "a", after: "c" }
const email = ["someone", "example.test"].join("@")
const all: SerializeOptions = { diagnostics: true }

/** A plain copy of a valid payload, with `patch` merged over it. */
function payload(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...(JSON.parse(JSON.stringify(base)) as Record<string, unknown>), ...patch }
}
function withPublic(patch: Record<string, unknown>): Record<string, unknown> {
  return payload({ public: { ...base.public, ...patch } })
}
function read(input: unknown, options: SerializeOptions = all): NormalizedError {
  const r = deserializeError(input, options)
  if (!r.ok) throw new Error(String(r.error.diagnostics?.message))
  return r.error
}
function refused(input: unknown, options: SerializeOptions = all): string {
  const r = deserializeError(input, options)
  if (r.ok) return "accepted"
  return `${r.reason}: ${String(r.error.diagnostics?.message)}`
}
/** A normalized error with extra fields, for `serializeError`. */
function like(patch: Record<string, unknown>): NormalizedError {
  return { ...base, ...patch } as NormalizedError
}
const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value))

describe("rejection details", () => {
  it.each<[unknown, string]>([
    [payload({ identity: 5 }), "identity is malformed"],
    [payload({ identity: { namespace: "A" } }), "identity is malformed"],
    [payload({ category: "Nope" }), "category is malformed"],
    [payload({ retry: 5 }), "retry is malformed"],
    [payload({ retry: { retryable: "maybe" } }), "retry is malformed"],
    [
      payload({ diagnostics: { origin: { ...frame, line: 1.5 } } }),
      "diagnostics.origin is malformed",
    ],
    [
      payload({ diagnostics: { origin: { ...frame, function: 1 } } }),
      "diagnostics.origin.function must be a string",
    ],
    [
      payload({ diagnostics: { snippet: { at: "a", after: "c" } } }),
      "diagnostics.snippet.before is required",
    ],
    [
      payload({ diagnostics: { snippet: { before: "b", after: "c" } } }),
      "diagnostics.snippet.at is required",
    ],
    [
      payload({ diagnostics: { snippet: { before: "b", at: "a" } } }),
      "diagnostics.snippet.after is required",
    ],
    [
      payload({ deprecated: { since: "1", replacedBy: 2 } }),
      "deprecated.replacedBy must be a string",
    ],
    [withPublic({ message: "" }), "public.message is required"],
  ])("case %#", (input, detail) => {
    expect(refused(input)).toBe(`invalid: ${detail}`)
  })

  it("accepts ten groups and refuses eleven", () => {
    const groups = Array.from({ length: 11 }, (_, i) => `g${i}`)
    expect(read(payload({ groups: groups.slice(0, 10) })).groups).toEqual(groups.slice(0, 10))
    expect(refused(payload({ groups }))).toBe("invalid: groups is malformed")
  })

  it("names an unreadable schema version", () => {
    expect(() => serializeError(like({ schemaVersion: 2 }))).toThrow(
      /^Cannot serialize: schemaVersion 2\.$/,
    )
    expect(refused(payload({ schemaVersion: 2 }))).toBe(
      "unsupported-version: unsupported schema version",
    )
  })

  it("says only that the payload is malformed when the reader itself fails", () => {
    const redaction = { ...createRedactionPolicy(), patterns: undefined } as never
    const scanned = payload({ diagnostics: { message: "m" } })
    expect(refused(scanned, { ...all, redaction })).toBe("invalid: malformed payload")
  })

  it("builds the whole failure error from the definition", () => {
    const r = deserializeError("{")
    expect(r.ok).toBe(false)
    expect(r.error.diagnostics).toStrictEqual({ message: "payload is not valid JSON" })
    expect(r.error.retry).toStrictEqual({ retryable: false })
    expect(r.error.causes).toStrictEqual([])
  })
})

describe("optional fields are present only when given", () => {
  it("leaves out everything the payload does not have", () => {
    const e = read(
      payload({
        public: { message: "m", messageId: "a" },
        retry: { retryable: false },
      }),
    )
    // The public block is the definition's, here CORE.UNKNOWN's.
    expect(Object.keys(e.public)).toEqual(["message", "messageId", "troubleshooting"])
    expect(Object.keys(e.retry)).toEqual(["retryable"])
    expect(Object.keys(e)).not.toContain("diagnostics")
  })

  it("has empty causes when the payload has none", () => {
    const input = payload()
    delete input["causes"]
    expect(read(input).causes).toStrictEqual([])
  })

  it("keeps each retry field on its own", () => {
    const delay = read(payload({ retry: { retryable: true, retryAfterMs: 0 } }))
    expect(delay.retry).toStrictEqual({ retryable: true, retryAfterMs: 0 })
    const why = read(payload({ retry: { retryable: true, reason: "busy" } }))
    expect(why.retry).toStrictEqual({ retryable: true, reason: "busy" })
  })

  it("keeps an origin function only when given", () => {
    const without = read(payload({ diagnostics: { origin: frame } }))
    expect(Object.keys(without.diagnostics ?? {})).toEqual(["origin"])
    expect(Object.keys(without.diagnostics?.origin ?? {})).toEqual(["file", "line", "column"])
    const withName = read(payload({ diagnostics: { origin: { ...frame, function: "run" } } }))
    expect(withName.diagnostics?.origin).toStrictEqual({ ...frame, function: "run" })
  })

  it("keeps a replacement only when given", () => {
    expect(Object.keys(read(payload({ deprecated: { since: "1" } })).deprecated ?? {})).toEqual([
      "since",
    ])
    expect(read(payload({ deprecated: { since: "1", replacedBy: "A.B" } })).deprecated).toEqual({
      since: "1",
      replacedBy: "A.B",
    })
  })

  it("keeps where and omitted only when given", () => {
    const e = read(payload({ truncated: [{ kind: "circular" }] }))
    expect(Object.keys(e.truncated?.[0] ?? {})).toEqual(["kind"])
  })
})

describe("redaction while reading", () => {
  it("redacts an email address in diagnostics, snippet and deprecation text", () => {
    const e = read(
      payload({
        diagnostics: { message: email, snippet: { ...snippet, at: email } },
        deprecated: { since: email },
      }),
    )
    expect(e.diagnostics?.message).toBe("[REDACTED]")
    expect(e.diagnostics?.snippet?.at).toBe("[REDACTED]")
    expect(e.deprecated?.since).toBe("[REDACTED]")
  })

  it("copies a public block the library made as it is, whatever the rules say", () => {
    const redaction = createRedactionPolicy({ patterns: [/unexpected/] })
    expect(serializeError(base, { redaction }).public).toEqual(base.public)
  })

  it("applies rules and records to diagnostics metadata", () => {
    const redaction = createRedactionPolicy({ paths: ["diagnostics.metadata.note"] })
    const e = read(payload({ diagnostics: { metadata: { note: "n", long: "x".repeat(50) } } }), {
      diagnostics: true,
      redaction,
      limits: { maxStringLength: 40 },
    })
    expect(e.diagnostics?.metadata).toEqual({ note: "[REDACTED]", long: "x".repeat(40) })
    expect(e.truncated).toContainEqual({ kind: "string-length", where: "diagnostics.metadata" })
  })
})

describe("truncation records", () => {
  it("treats records as the same only when kind and place both match", () => {
    const out = serializeError(
      like({
        diagnostics: { message: "x".repeat(30) },
        truncated: [
          { kind: "string-length", where: "elsewhere" },
          { kind: "circular", where: "diagnostics.message" },
        ],
      }),
      { diagnostics: true, limits: { maxStringLength: 29 } },
    )
    expect(out.truncated).toEqual([
      { kind: "string-length", where: "elsewhere" },
      { kind: "circular", where: "diagnostics.message" },
      { kind: "string-length", where: "diagnostics.message" },
    ])
  })

  it("keeps twenty records at most", () => {
    const truncated = Array.from({ length: 20 }, (_, i) => ({ kind: "circular", where: `w${i}` }))
    const out = serializeError(
      like({ public: { ...base.public, message: "x".repeat(30) }, truncated }),
      { limits: { maxStringLength: 29 } },
    )
    expect(out.truncated).toEqual(truncated)
  })

  it("records that the property budget ran out while reading the records", () => {
    const e = read(payload({ truncated: [{ kind: "circular" }, { kind: "cause-depth" }] }), {
      limits: { maxInspectedProperties: 18 },
    })
    expect(e.truncated).toStrictEqual([{ kind: "property-limit", where: "truncated", omitted: 2 }])
  })
})

describe("trimming relations in serializeError", () => {
  const three = like({ causes: [base, base, base] })

  it("cuts causes at the depth limit to an empty list", () => {
    const out = serializeError(like({ causes: [like({ causes: [base] })] }), {
      limits: { maxCauseDepth: 1 },
    })
    expect(out.causes[0]?.causes).toStrictEqual([])
    expect(out.causes[0]?.truncated).toStrictEqual([
      { kind: "cause-depth", where: "causes", omitted: 1 },
    ])
  })

  it("stops at the error count and says how many were left out", () => {
    const out = serializeError(three, { limits: { maxErrorNodes: 2 } })
    expect(out.causes).toHaveLength(1)
    expect(out.truncated).toStrictEqual([{ kind: "error-count", where: "causes", omitted: 2 }])
  })

  it("keeps the children read before the property budget ran out", () => {
    const out = serializeError(three, { limits: { maxInspectedProperties: 34 } })
    expect(out.causes).toHaveLength(1)
    expect(out.truncated).toStrictEqual([{ kind: "property-limit", where: "causes", omitted: 2 }])
  })

  it("does not swallow an invalid child", () => {
    expect(() => serializeError(like({ causes: [like({ level: "loud" })] }))).toThrow(
      /^Cannot serialize: level is malformed\.$/,
    )
  })
})

describe("the property budget for a whole tree", () => {
  const wide = (n: number): Record<string, unknown> =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 1]))
  const cut = (n: number, limits: SerializeOptions["limits"]): boolean =>
    read(withPublic({ details: wide(n) }), { limits: limits ?? {} }).truncated?.some(
      (t) => t.kind === "property-limit",
    ) ?? false

  it("never goes below the default, whatever the error count", () => {
    expect(cut(150, { maxErrorNodes: 1 })).toBe(false)
  })

  it("grows with the number of errors allowed", () => {
    expect(cut(10_500, {})).toBe(false)
  })

  it("is exactly what the caller asked for", () => {
    expect(refused(payload(), { limits: { maxInspectedProperties: 5 } })).not.toBe("accepted")
  })
})

describe("byte counting", () => {
  it.each(["\u007f", "\u0080", "߿", "ࠀ", "￿", "\u{10000}", "\udc00"])(
    "accepts text of exactly the limit, case %#",
    (piece) => {
      const text = JSON.stringify(withPublic({ message: "MARK" })).replace("MARK", () =>
        piece.repeat(40),
      )
      const size = Buffer.byteLength(text)
      const at = deserializeError(text, { limits: { maxSerializedBytes: size + 200 } })
      expect(at.ok).toBe(true)
      // Padding is dropped by parsing, so only the size of the text decides these two.
      const padded = `${text}${" ".repeat(200)}`
      const limit = size + 200
      expect(refused(padded, { limits: { maxSerializedBytes: limit } })).toBe("accepted")
      expect(refused(padded, { limits: { maxSerializedBytes: limit - 1 } })).toBe(
        "too-large: payload exceeds maxSerializedBytes",
      )
    },
  )

  it("measures the rebuilt object against the same limit", () => {
    const size = bytes(read(payload()))
    expect(refused(payload(), { limits: { maxSerializedBytes: size } })).toBe("accepted")
    expect(refused(payload(), { limits: { maxSerializedBytes: size - 1 } })).toBe(
      "too-large: payload exceeds maxSerializedBytes",
    )
  })
})

describe("shrinking at exact sizes", () => {
  const boom = defineError({
    namespace: "FIT",
    code: "BIG",
    category: "runtime",
    publicMessage: "It failed.",
    troubleshooting: null,
  })
  const plain = serializeError(normalizeError(boom.create(), { includeStack: false }))
  const big = {
    ...plain,
    public: fail(
      defineError({
        namespace: "FIT",
        code: "LONG",
        category: "runtime",
        publicMessage: "m".repeat(400),
        messageId: "a",
        parameters: { blob: { type: "text", reason: "test", maxLength: 600 } },
        troubleshooting: null,
      }),
      { parameters: { blob: "d".repeat(600) } },
    )[1].public,
    diagnostics: { message: "g".repeat(800) },
    context: { requestId: "c".repeat(300) },
    causes: [base],
  } as NormalizedError
  const shrink = (maxSerializedBytes: number): NormalizedError =>
    serializeError(big, { diagnostics: true, limits: { maxSerializedBytes } })
  const full = shrink(1_000_000)
  const noDiagnostics = shrink(bytes(full) - 1)
  const flat = shrink(bytes(noDiagnostics) - 1)
  const small = shrink(bytes(flat) - 1)

  it("returns each stage when it fits exactly", () => {
    expect(Object.keys(noDiagnostics)).not.toContain("diagnostics")
    expect(noDiagnostics.causes).toHaveLength(1)
    expect(shrink(bytes(noDiagnostics))).toEqual(noDiagnostics)
    expect(flat.causes).toEqual([])
    expect(Object.keys(flat)).not.toContain("diagnostics")
    expect(shrink(bytes(flat))).toEqual(flat)
    expect(Object.keys(small.public)).toEqual(["message", "messageId"])
    expect(small.public.message).toBe("m".repeat(200))
    expect(shrink(bytes(small))).toEqual(small)
  })

  it("keeps twenty records when it adds the reason for the cut", () => {
    const truncated = Array.from({ length: 20 }, (_, i) => ({ kind: "circular", where: `w${i}` }))
    const input = { ...big, truncated } as NormalizedError
    const whole = serializeError(input, { diagnostics: true })
    const out = serializeError(input, {
      diagnostics: true,
      limits: { maxSerializedBytes: bytes(whole) - 1 },
    })
    expect(out.truncated).toEqual([...truncated.slice(0, 19), { kind: "output-size" }])
  })
})

it("writes the same text from stringifyError as from serializeError", () => {
  expect(stringifyError(base)).toBe(JSON.stringify(serializeError(base)))
})
