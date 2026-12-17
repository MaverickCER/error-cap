import { beforeEach, describe, expect, it, vi } from "vitest"

// The modules are loaded again inside each test, so module-level helpers are built while the test runs.
async function load() {
  vi.resetModules()
  const core = await import("../src/index.js")
  const Order = core.defineError({
    namespace: "WIREP",
    code: "ORDER",
    category: "not-found",
    publicMessage: "Order {count} is missing.",
    troubleshooting: null,
    parameters: { count: { type: "integer" } },
    retry: { retryable: true },
  })
  const Internal = core.defineError({
    namespace: "WIREP",
    code: "INTERNAL",
    category: "runtime",
    audience: "maintainer",
  })
  return { ...core, Order, Internal }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

const YEAR_MS = 31_536_000_000
const read = (body: object) => m.fromProblemDetails({ code: "WIREP.ORDER", ...body }, [m.Order])
const stored = (retry: unknown) => m.rebuildError({ code: "WIREP.ORDER", retry }, [m.Order]).retry
const FIELDS = [{ path: ["name"], code: "required" }]

describe("fromProblemDetails", () => {
  it("keeps the declared parameters of the matched definition", () => {
    expect(read({ parameters: { count: 3 } }).public.parameters).toEqual({ count: 3 })
  })

  it("keeps the definition's retry advice when the body has none", () => {
    expect(read({}).retry).toEqual({ retryable: true })
    expect(read({ retryAfterSeconds: -1 }).retry).toEqual({ retryable: true })
    expect(read({ retryable: false, retryAfterSeconds: -1 }).retry).toEqual({ retryable: false })
  })

  it("takes a problem code from the message id only after the validation prefix", () => {
    const fields = read({
      errors: [
        { path: ["a"], messageId: "required" },
        { path: ["b"], messageId: "validation.required" },
      ],
    }).public.fields
    expect(fields).toEqual([
      { path: ["a"], code: "invalid" },
      { path: ["b"], code: "required" },
    ])
  })

  it("reads at most 51 listed problems, so one is reported as left out", () => {
    const errors = Array.from({ length: 60 }, () => ({ path: ["a"], code: "required" }))
    const error = read({ errors })
    expect(error.public.fields).toHaveLength(50)
    expect(error.truncated).toEqual([
      { kind: "validation-issues", where: "public.fields", omitted: 1 },
    ])
  })

  it("skips listed items that are not objects or name no path, without counting them", () => {
    const valid = Array.from({ length: 50 }, () => ({ path: ["a"], code: "required" }))
    const functionItem = Object.assign(() => undefined, { path: ["f"], code: "required" })
    for (const extra of [null, "text", { code: "required" }, functionItem]) {
      const error = read({ errors: [extra, ...valid] })
      expect(error.public.fields).toHaveLength(50)
      expect(error.public.fields?.[0]).toEqual({ path: ["a"], code: "required" })
      expect(error.truncated).toBeUndefined()
    }
  })

  it("reads no members from a body that is a function", () => {
    const body = Object.assign(() => undefined, { code: "WIREP.ORDER" })
    expect(m.fromProblemDetails(body, [m.Order]).identity.code).toBe("CORE.UNKNOWN")
  })

  it("keeps the retry advice when there is no code, whatever the definitions are", () => {
    const error = m.fromProblemDetails({ retryable: true }, [m.Order, m.Order])
    expect(error.retry).toEqual({ retryable: true })
  })

  it("gives a maintainer error no field problems", () => {
    const error = m.fromProblemDetails({ code: "WIREP.INTERNAL", errors: FIELDS }, [m.Internal])
    expect(error.identity.code).toBe("WIREP.INTERNAL")
    expect(error.public.fields).toBeUndefined()
    expect(error.diagnostics?.metadata).toBeUndefined()
  })

  it("keeps the unmatched code when the body also lists problems", () => {
    const error = m.fromProblemDetails({ code: "OTHER.THING", errors: FIELDS })
    expect(error.identity.code).toBe("CORE.UNKNOWN")
    expect(error.diagnostics?.originalCode).toBe("OTHER.THING")
  })

  it("records no original code for a code that is not text", () => {
    const error = m.fromProblemDetails({ code: 5, retryable: true })
    expect(error.diagnostics?.originalCode).toBeUndefined()
    expect(error.retry).toEqual({ retryable: true })
  })
})

describe("rebuildError", () => {
  it("keeps a stored delay from zero to one year", () => {
    expect(stored({ retryable: false, retryAfterMs: 0 })).toEqual({
      retryable: false,
      retryAfterMs: 0,
    })
    expect(stored({ retryable: false, retryAfterMs: YEAR_MS })).toEqual({
      retryable: false,
      retryAfterMs: YEAR_MS,
    })
    expect(stored({ retryable: false, retryAfterMs: 40_000 })).toEqual({
      retryable: false,
      retryAfterMs: 40_000,
    })
  })

  it("drops a stored delay outside that range and keeps the flag", () => {
    expect(stored({ retryable: false, retryAfterMs: -1 })).toEqual({ retryable: false })
    expect(stored({ retryable: false, retryAfterMs: YEAR_MS + 1 })).toEqual({ retryable: false })
  })

  it("reads a flag that is not a boolean as unknown", () => {
    expect(stored({ retryable: "yes", retryAfterMs: 5 })).toEqual({
      retryable: "unknown",
      retryAfterMs: 5,
    })
    expect(stored({ retryAfterMs: 5 })).toEqual({ retryable: "unknown", retryAfterMs: 5 })
  })

  it("keeps the matched code when the retry block is null", () => {
    const error = m.rebuildError({ code: "WIREP.ORDER", retry: null }, [m.Order])
    expect(error.identity.code).toBe("WIREP.ORDER")
  })

  it("reads no members from a function", () => {
    const value = Object.assign(() => undefined, { code: "WIREP.ORDER" })
    expect(m.rebuildError(value, [m.Order]).identity.code).toBe("CORE.UNKNOWN")
  })

  it("keeps the field problems of a user error", () => {
    const top = m.rebuildError({ code: "WIREP.ORDER", fields: FIELDS }, [m.Order])
    expect(top.public.fields).toEqual(FIELDS)
    const nested = m.rebuildError(
      { identity: { code: "WIREP.ORDER" }, public: { fields: FIELDS } },
      [m.Order],
    )
    expect(nested.public.fields).toEqual(FIELDS)
  })

  it("gives a maintainer error no field problems", () => {
    const error = m.rebuildError({ code: "WIREP.INTERNAL", fields: FIELDS }, [m.Internal])
    expect(error.identity.code).toBe("WIREP.INTERNAL")
    expect(error.diagnostics?.metadata).toBeUndefined()
  })

  it("keeps the unmatched code when the value also lists problems", () => {
    const error = m.rebuildError({ code: "OTHER.THING", fields: FIELDS })
    expect(error.diagnostics?.originalCode).toBe("OTHER.THING")
  })

  it("records no original code for a code that is not text", () => {
    expect(m.rebuildError({ code: 5 }).diagnostics?.originalCode).toBeUndefined()
  })

  it("takes no retry advice for a code that matches nothing", () => {
    const error = m.rebuildError({ code: "OTHER.THING", retry: { retryable: true } })
    expect(error.retry).toEqual({ retryable: "unknown" })
  })

  it("reads a message id only when it is text", () => {
    const listed = [{ path: ["a"], messageId: 5 }]
    for (const error of [
      m.fromProblemDetails({ code: "WIREP.ORDER", errors: listed }, [m.Order]),
      m.rebuildError({ code: "WIREP.ORDER", fields: listed }, [m.Order]),
    ])
      expect(error.public.fields).toEqual([{ path: ["a"], code: "invalid" }])
  })

  it("records no original code for a code that matched", () => {
    const value = { code: "WIREP.ORDER" }
    expect(m.fromProblemDetails(value, [m.Order]).diagnostics?.originalCode).toBeUndefined()
    expect(m.rebuildError(value, [m.Order]).diagnostics?.originalCode).toBeUndefined()
  })
})
