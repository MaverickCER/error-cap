import { describe, expect, it } from "vitest"
import { coreErrors } from "../src/index.js"
import { createDatabaseErrorParser } from "../src/database/index.js"
import { createFetchErrorParser, networkErrors } from "../src/fetch/index.js"
import { createStripeErrorParser, stripeErrors } from "../src/stripe/index.js"
import { asFunction, matches, parsed } from "./adapters-support.js"

describe("fetch parser, exact matching", () => {
  const parser = createFetchErrorParser()

  it("declares every definition it can return", () => {
    expect(parser.produces).toStrictEqual([
      networkErrors.CONNECTION_REFUSED,
      networkErrors.CONNECTION_RESET,
      networkErrors.DNS_FAILED,
      networkErrors.INVALID_URL,
      coreErrors.TIMEOUT,
      coreErrors.CANCELLED,
    ])
  })

  it("does not match unknown, non-text or inherited codes", () => {
    const inputs = [
      null,
      "ECONNREFUSED",
      asFunction({ code: "ECONNREFUSED" }),
      { code: ["ECONNREFUSED"] },
      { code: "constructor" },
      { cause: null },
      { cause: asFunction({ code: "ECONNREFUSED" }) },
      { cause: { code: "EWHATEVER" } },
      { cause: { code: ["ECONNREFUSED"] } },
    ]
    for (const [index, input] of inputs.entries()) {
      expect([index, matches(parser, input)]).toStrictEqual([index, false])
      expect([index, parsed(parser, input)]).toStrictEqual([index, undefined])
    }
  })

  it("reads the cause when the own code is not a known one", () => {
    expect(parsed(parser, { code: "EWHATEVER", cause: { code: "ECONNRESET" } })).toStrictEqual({
      definition: networkErrors.CONNECTION_RESET,
      diagnostics: { source: "fetch", originalCode: "ECONNRESET" },
    })
  })
})

describe("database parser, exact matching", () => {
  const postgres = createDatabaseErrorParser({ driver: "postgres" })
  const sqlite = createDatabaseErrorParser({ driver: "sqlite" })
  const mysql = createDatabaseErrorParser({ driver: "mysql" })

  it("needs a whole SQLSTATE", () => {
    for (const code of ["X23505", "23505X", ["23505"], 23505])
      expect(matches(postgres, { code, severity: "ERROR" })).toBe(false)
  })

  it("takes any one postgres field as evidence", () => {
    for (const key of ["severity", "routine", "constraint", "schema", "table"]) {
      expect([key, matches(postgres, { code: "23505", [key]: "x" })]).toStrictEqual([key, true])
      expect([key, matches(postgres, { code: "23505", [key]: 1 })]).toStrictEqual([key, false])
    }
  })

  it("needs the driver's prefix at the start of the code", () => {
    expect(matches(sqlite, { code: "XSQLITE_BUSY" })).toBe(false)
    expect(matches(sqlite, { code: 5 })).toBe(false)
    expect(matches(mysql, { code: "XER_DUP_ENTRY", errno: 1 })).toBe(false)
    expect(matches(mysql, { code: "XPROTOCOL_X", errno: 1 })).toBe(false)
    expect(matches(mysql, { code: "ER_DUP_ENTRY", errno: 1 })).toBe(true)
  })

  it("never matches a function", () => {
    expect(matches(postgres, asFunction({ code: "23505", severity: "ERROR" }))).toBe(false)
    expect(matches(postgres, null)).toBe(false)
  })

  it("returns nothing for a matched code outside its table", () => {
    expect(parsed(postgres, { code: "42601", severity: "ERROR" })).toBeUndefined()
  })
})

describe("stripe parser, exact output", () => {
  const parser = createStripeErrorParser()

  it("records only the stripe type for a bare error", () => {
    expect(parsed(parser, { raw: {}, type: "card_error" })).toStrictEqual({
      definition: stripeErrors.CARD_ERROR,
      diagnostics: {
        provider: "stripe",
        originalCode: "card_error",
        metadata: { stripeType: "card_error" },
      },
    })
  })

  it("records every field that is present", () => {
    const input = {
      raw: {},
      type: "invalid_request_error",
      code: "c",
      decline_code: "d",
      param: "amount",
      requestId: "req",
      statusCode: 400,
      doc_url: "docs",
      payment_intent: { id: "pi" },
    }
    expect(parsed(parser, input)).toStrictEqual({
      definition: stripeErrors.INVALID_REQUEST,
      diagnostics: {
        provider: "stripe",
        originalCode: "c",
        metadata: {
          stripeType: "invalid_request_error",
          declineCode: "d",
          param: "amount",
          requestId: "req",
          statusCode: 400,
          docUrl: "docs",
          paymentIntentId: "pi",
        },
      },
      fields: [{ path: ["amount"], code: "invalid" }],
    })
  })

  it("ignores fields of the wrong type or empty", () => {
    const input = {
      raw: {},
      type: "card_error",
      code: 5,
      param: "",
      status: "429",
      payment_intent: asFunction({ id: "pi" }),
    }
    expect(parsed(parser, input)).toStrictEqual(parsed(parser, { raw: {}, type: "card_error" }))
    expect(parsed(parser, { raw: {}, type: "card_error", payment_intent: null })).toStrictEqual(
      parsed(parser, { raw: {}, type: "card_error" }),
    )
  })

  it("does not match functions or unknown types", () => {
    for (const input of [
      null,
      asFunction({ type: "card_error" }),
      { type: "nope" },
      { type: "constructor" },
      { rawType: "nope", type: "StripeCardError" },
      { error: null },
    ])
      expect(matches(parser, input)).toBe(false)
  })

  it("prefers rawType and reads a wrapper only when it is the sole field", () => {
    expect(parsed(parser, { rawType: "api_error", raw: {}, type: "card_error" })).toMatchObject({
      definition: stripeErrors.API_ERROR,
    })
    expect(
      parsed(parser, { error: { raw: {}, type: "card_error" }, raw: {}, type: "api_error" }),
    ).toMatchObject({
      definition: stripeErrors.API_ERROR,
    })
    expect(parsed(parser, { error: { raw: {}, type: "StripeCardError" } })).toMatchObject({
      definition: stripeErrors.CARD_ERROR,
    })
  })

  it("reads decline codes on card errors only", () => {
    expect(parsed(parser, { raw: {}, type: "api_error", code: "expired_card" })).toMatchObject({
      definition: stripeErrors.API_ERROR,
    })
    expect(parsed(parser, { raw: {}, type: "card_error", code: "expired_card" })).toMatchObject({
      definition: stripeErrors.CARD_EXPIRED,
    })
  })

  it("maps the rate limit code whatever the type", () => {
    expect(parsed(parser, { raw: {}, type: "api_error", code: "rate_limit" })).toMatchObject({
      definition: stripeErrors.RATE_LIMITED,
    })
  })

  it("never applies an override to a missing code", () => {
    const own = createStripeErrorParser({ overrides: { undefined: stripeErrors.API_ERROR } })
    expect(parsed(own, { raw: {}, type: "card_error" })).toMatchObject({
      definition: stripeErrors.CARD_ERROR,
    })
  })

  it("publishes a safe param on an invalid request only", () => {
    const details = (type: string, param: string): unknown =>
      (parsed(parser, { type, param }) as { fields?: unknown }).fields
    const longest = "a".repeat(100)
    expect(details("invalid_request_error", longest)).toStrictEqual([
      { path: [longest], code: "invalid" },
    ])
    expect(details("invalid_request_error", "items[0].price_1")).toStrictEqual([
      { path: ["items", "0", "price_1"], code: "invalid" },
    ])
    expect(details("invalid_request_error", `${longest}a`)).toBeUndefined()
    expect(details("invalid_request_error", " amount")).toBeUndefined()
    expect(details("invalid_request_error", "amount ")).toBeUndefined()
    expect(details("card_error", "amount")).toBeUndefined()
  })
})
