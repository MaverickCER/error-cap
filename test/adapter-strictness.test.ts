import { describe, expect, it } from "vitest"
import { createNormalizer } from "../src/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"
import { createFetchErrorParser, normalizeHttpResponse } from "../src/fetch/index.js"

const stripe = createNormalizer({ parsers: [createStripeErrorParser()] })
const fetchN = createNormalizer({ parsers: [createFetchErrorParser()] })

describe("stripe parser needs a real Stripe shape, not only a type string", () => {
  it("does not map a bare type and code", () => {
    expect(stripe.normalize({ type: "StripeCardError", code: "card_declined" }).identity.code).toBe(
      "CORE.UNKNOWN",
    )
    expect(stripe.normalize({ type: "card_error", code: "card_declined" }).identity.code).toBe(
      "CORE.UNKNOWN",
    )
  })
  it("does not map a wrapped body that only names a type", () => {
    expect(stripe.normalize({ error: { type: "card_error" } }).identity.code).toBe("CORE.UNKNOWN")
  })
  it("maps an SDK error (type, rawType, requestId, statusCode)", () => {
    const sdk = Object.assign(new Error("x"), {
      type: "StripeCardError",
      rawType: "card_error",
      code: "card_declined",
      requestId: "req_1",
      statusCode: 402,
    })
    expect(stripe.normalize(sdk).identity.code).toBe("STRIPE.CARD_DECLINED")
  })
  it("maps a raw API body that carries a Stripe-only field", () => {
    const body = {
      error: { type: "card_error", code: "card_declined", decline_code: "expired_card" },
    }
    expect(stripe.normalize(body).identity.code).toBe("STRIPE.CARD_EXPIRED")
    const docUrl = { error: { type: "card_error", doc_url: "https://stripe.com/docs/error-codes" } }
    expect(stripe.normalize(docUrl).identity.code).toBe("STRIPE.CARD_ERROR")
  })
})

describe("fetch parser: Retry-After is capped", () => {
  it("caps a huge seconds value at 24 hours", () => {
    const e = normalizeHttpResponse({ status: 503, headers: { "retry-after": "999999999" } })
    expect(e.retry.retryAfterMs).toBe(86_400_000)
  })
  it("caps a far-future date value at 24 hours", () => {
    const e = normalizeHttpResponse(
      { status: 503, headers: { "retry-after": "Wed, 21 Oct 2099 07:28:00 GMT" } },
      { now: () => 0 },
    )
    expect(e.retry.retryAfterMs).toBe(86_400_000)
  })
  it("keeps a small value as it is", () => {
    const e = normalizeHttpResponse({ status: 429, headers: { "retry-after": "7" } })
    expect(e.retry.retryAfterMs).toBe(7000)
  })
})

describe("fetch parser: browser failures", () => {
  it.each(["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])(
    "maps a TypeError %j to a network code",
    (message) => {
      const e = fetchN.normalize(new TypeError(message))
      expect(e.identity.code.startsWith("NETWORK.")).toBe(true)
      expect(e.diagnostics?.originalCode).toBe("FAILED_TO_FETCH")
    },
  )
  it("does not map any other TypeError, or a non-TypeError with the same text", () => {
    expect(fetchN.normalize(new TypeError("x is not a function")).identity.code).toBe(
      "CORE.UNKNOWN",
    )
    expect(fetchN.normalize(new Error("Failed to fetch")).identity.code).toBe("CORE.UNKNOWN")
  })
  it("maps an error named AbortError to cancelled and TimeoutError to timeout", () => {
    expect(
      fetchN.normalize(Object.assign(new Error("x"), { name: "AbortError" })).identity.code,
    ).toBe("CORE.CANCELLED")
    expect(
      fetchN.normalize(Object.assign(new Error("x"), { name: "TimeoutError" })).identity.code,
    ).toBe("CORE.TIMEOUT")
  })
})
