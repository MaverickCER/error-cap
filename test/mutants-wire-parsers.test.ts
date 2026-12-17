import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ParserContext } from "../src/index.js"

// The modules are loaded again inside each test, so module-level maps are built while the test runs.
async function load() {
  vi.resetModules()
  const [core, database, fetch, stripe] = await Promise.all([
    import("../src/index.js"),
    import("../src/database/index.js"),
    import("../src/fetch/index.js"),
    import("../src/stripe/index.js"),
  ])
  return { ...core, ...database, ...fetch, ...stripe }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

/** A context that reads own members of an object or a function. */
const ctx = {
  inspect: (value: object) => new Map(Object.entries(value)),
} as unknown as ParserContext

describe("database driver option", () => {
  const create = (driver: unknown) => () => m.createDatabaseErrorParser({ driver: driver as never })
  const errorName = () => undefined

  it("says what is needed for null", () => {
    expect(create(null)).toThrow("createDatabaseErrorParser needs { driver:")
  })

  it("refuses a name that is not a lower-case token", () => {
    for (const name of ["Abc", "1abc", "abc!", "a b", true, undefined])
      expect(create({ contract: 1, name, errorName }), String(name)).toThrow(
        "CORE.INVALID_INPUT: the database driver is missing name.",
      )
    expect(create({ contract: 1, name: "my-db2", errorName })().id).toBe("database.my-db2")
  })

  it("throws with the invalid input code", () => {
    expect(create({})).toThrow(expect.objectContaining({ code: "CORE.INVALID_INPUT" }))
  })

  it("does not match a name it has no definition for", () => {
    const parser = create({ contract: 1, name: "mine", errorName: () => "NOPE" })()
    expect(parser.match({ code: "X1" }, ctx)).toBe(false)
  })
})

describe("fetch parser", () => {
  const originalCode = (input: unknown) =>
    m.createFetchErrorParser().parse(input, ctx)?.diagnostics?.originalCode

  it("reads an abort or timeout name", () => {
    expect(originalCode({ name: "AbortError" })).toBe("AbortError")
    expect(originalCode({ name: "TimeoutError" })).toBe("TimeoutError")
    const timeout = m.createFetchErrorParser().parse({ name: "TimeoutError" }, ctx)
    expect(timeout?.definition.identity.code).toBe("CORE.TIMEOUT")
  })

  it("reads a genuine DOMException", () => {
    expect(originalCode(new DOMException("x", "AbortError"))).toBe("AbortError")
    expect(originalCode(new DOMException("x", "TimeoutError"))).toBe("TimeoutError")
  })

  it("does not take a value with an unreadable prototype for a TypeError", () => {
    const hostile = new Proxy(
      { message: "Failed to fetch" },
      {
        getPrototypeOf() {
          throw new Error("no")
        },
      },
    )
    expect(m.createFetchErrorParser().match(hostile, ctx)).toBe(false)
  })
})

describe("normalizeHttpResponse", () => {
  const full = { diagnostics: "full" } as const

  it("takes settings that are not an object as none", () => {
    expect(m.normalizeHttpResponse({ status: 500 }, null as never).identity.code).toBe(
      "CORE.UNKNOWN",
    )
    const callable = Object.assign(() => undefined, { diagnostics: "full" })
    const error = m.normalizeHttpResponse(
      { status: 500, statusText: "Server Error" },
      callable as never,
    )
    expect(error.diagnostics?.metadata?.["http"]).toEqual({ status: 500 })
  })

  it("normalizes an empty object when there is no body", () => {
    const none = m.normalizeHttpResponse({ status: 500 }, full)
    expect(none.diagnostics?.thrownType).toBe(m.normalizeError({}, full).diagnostics?.thrownType)
  })

  it("adds no status text when the response has none", () => {
    const error = m.normalizeHttpResponse({ status: 500 }, full)
    expect(error.diagnostics?.metadata?.["http"]).toEqual({ status: 500 })
  })

  it("searches only the first 1000 characters of the status text", () => {
    const secret = "q7".repeat(495)
    const error = m.normalizeHttpResponse(
      { status: 500, statusText: `${secret} ${"b".repeat(50)}` },
      { ...full, redaction: m.createRedactionPolicy({ values: [secret] }) },
    )
    const http = error.diagnostics?.metadata?.["http"] as { statusText: string }
    expect(http.statusText).toBe(`[REDACTED] ${"b".repeat(9)}`)
  })

  it("keeps the metadata the body's parser set", () => {
    const error = m.normalizeHttpResponse(
      {
        status: 402,
        body: { error: { type: "card_error", code: "card_declined", request_id: "req_1" } },
      },
      { parsers: [m.createStripeErrorParser()] },
    )
    expect(error.diagnostics?.metadata?.["requestId"]).toBe("req_1")
    expect(error.diagnostics?.metadata?.["http"]).toEqual({ status: 402 })
  })
})

describe("stripe parser", () => {
  const match = (input: unknown) => m.createStripeErrorParser().match(input, ctx)
  const stripeLike = { type: "card_error", requestId: "req_1" }

  it("records an advice code only when it is text", () => {
    const parsed = m.createStripeErrorParser().parse({ ...stripeLike, advice_code: 12 }, ctx)
    expect(parsed?.diagnostics?.metadata).toEqual({ stripeType: "card_error", requestId: "req_1" })
  })

  it("does not count a null member as a Stripe member", () => {
    expect(match({ type: "card_error", requestId: null })).toBe(false)
    expect(match(stripeLike)).toBe(true)
  })

  it("reads no members from a function, bare or wrapped", () => {
    const fn = Object.assign(() => undefined, stripeLike)
    expect(match(fn)).toBe(false)
    expect(match({ error: fn })).toBe(false)
  })

  it("drops the empty parts of a bracketed parameter name", () => {
    const parsed = m
      .createStripeErrorParser()
      .parse({ type: "invalid_request_error", requestId: "r", param: "card[number]" }, ctx)
    expect(parsed?.fields).toEqual([{ path: ["card", "number"], code: "invalid" }])
  })
})
