import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ParserContext } from "../src/index.js"

// The adapter is loaded again for each test, so its tables and patterns are built while the test runs.
async function load() {
  vi.resetModules()
  const [core, stripe] = await Promise.all([
    import("../src/index.js"),
    import("../src/stripe/index.js"),
  ])
  return { ...core, ...stripe }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

const ctx = {
  inspect: (value: object) => new Map(Object.entries(value)),
} as unknown as ParserContext

const parse = (props: Record<string, unknown>) =>
  m.createStripeErrorParser().parse({ requestId: "r", ...props }, ctx)
const codeOf = (props: Record<string, unknown>) => parse(props)?.definition.shortCode

// Short code, HTTP status, retryable, developer fix.
const DEFINITIONS = [
  [
    "CARD_DECLINED",
    402,
    false,
    "Nothing to fix in code: the issuer declined. Offer another payment method.",
  ],
  [
    "INSUFFICIENT_FUNDS",
    402,
    false,
    "Nothing to fix in code: the card has too little money. Offer another payment method.",
  ],
  ["CARD_EXPIRED", 402, false, "Nothing to fix in code: ask for a card that has not expired."],
  [
    "CARD_CVC_INVALID",
    402,
    false,
    "Ask for the security code again; check the form passes it to Stripe unchanged.",
  ],
  [
    "CARD_NUMBER_INVALID",
    402,
    false,
    "Ask for the card number again; check the form passes it to Stripe unchanged.",
  ],
  [
    "PROCESSING_FAILED",
    502,
    "unknown",
    "Retry later. When it keeps happening, check Stripe's status page and the request id in diagnostics.",
  ],
  [
    "CARD_ERROR",
    402,
    "unknown",
    "Read diagnostics.originalCode for the decline code and add a mapping when it recurs.",
  ],
  [
    "INVALID_REQUEST",
    500,
    false,
    "Compare the request with Stripe's API reference. diagnostics.metadata names the parameter.",
  ],
  [
    "RESOURCE_MISSING",
    500,
    false,
    "Check that the id exists in this Stripe account and mode (test or live).",
  ],
  [
    "IDEMPOTENCY_CONFLICT",
    409,
    false,
    "Use a new idempotency key, or send exactly the request the key was first used with.",
  ],
  ["RATE_LIMITED", 503, true, "Back off and retry, and lower the request rate."],
  [
    "AUTHENTICATION_FAILED",
    500,
    "unknown",
    "Check the API key belongs to this mode and was not rolled or deleted.",
  ],
  ["PERMISSION_DENIED", 500, "unknown", "Give the restricted key the permission this call needs."],
  ["CONNECTION_FAILED", 502, "unknown", "Check network access to the Stripe API and retry."],
  [
    "API_ERROR",
    502,
    "unknown",
    "Retry later. When it persists, contact Stripe support with the request id.",
  ],
] as const

describe("stripe definitions", () => {
  it.each(DEFINITIONS)("%s", (code, httpStatus, retryable, developerFix) => {
    const definition = m.stripeErrors[code]
    expect(definition).toMatchObject({
      namespace: "STRIPE",
      shortCode: code,
      httpStatus,
      developerFix,
      groups: ["stripe", "payments"],
      owner: "@maverickcer/error-cap/stripe",
    })
    expect(definition.retry.retryable).toBe(retryable)
  })
})

describe("stripe mapping", () => {
  it.each([
    ["insufficient_funds", "INSUFFICIENT_FUNDS"],
    ["expired_card", "CARD_EXPIRED"],
    ["incorrect_cvc", "CARD_CVC_INVALID"],
    ["invalid_cvc", "CARD_CVC_INVALID"],
    ["incorrect_number", "CARD_NUMBER_INVALID"],
    ["invalid_number", "CARD_NUMBER_INVALID"],
    ["processing_error", "PROCESSING_FAILED"],
    ["card_declined", "CARD_DECLINED"],
  ])("maps the card code %s", (code, expected) => {
    expect(codeOf({ type: "card_error", code })).toBe(expected)
    expect(codeOf({ type: "card_error", decline_code: code })).toBe(expected)
  })

  it.each([
    ["StripeCardError", "card_error", "CARD_ERROR"],
    ["StripeInvalidRequestError", "invalid_request_error", "INVALID_REQUEST"],
    ["StripeAPIError", "api_error", "API_ERROR"],
    ["StripeAuthenticationError", "authentication_error", "AUTHENTICATION_FAILED"],
    ["StripeRateLimitError", "rate_limit_error", "RATE_LIMITED"],
    ["StripeConnectionError", "api_connection_error", "CONNECTION_FAILED"],
    ["StripePermissionError", "permission_error", "PERMISSION_DENIED"],
    ["StripeIdempotencyError", "idempotency_error", "IDEMPOTENCY_CONFLICT"],
  ])("maps %s and the raw type %s", (sdk, raw, expected) => {
    for (const type of [sdk, raw]) {
      const parsed = parse({ type })
      expect(parsed?.definition.shortCode).toBe(expected)
      expect(parsed?.diagnostics?.metadata?.["stripeType"]).toBe(raw)
    }
  })

  it("applies an override given by the caller", () => {
    const mine = m.defineError({
      namespace: "APP",
      code: "BROKE",
      category: "payment",
      publicMessage: "No.",
      troubleshooting: null,
    })
    const parser = m.createStripeErrorParser({ overrides: { insufficient_funds: mine } })
    const parsed = parser.parse(
      { type: "card_error", requestId: "r", decline_code: "insufficient_funds" },
      ctx,
    )
    expect(parsed?.definition).toBe(mine)
  })
})

describe("stripe advice and codes", () => {
  it.each([
    ["try_again_later", true],
    ["do_not_try_again", false],
    ["confirm_card_data", false],
  ])("reads %s as retryable %s", (advice_code, retryable) => {
    expect(parse({ type: "card_error", advice_code })?.retry).toEqual({
      retryable,
      reason: `provider-advice.${advice_code}`,
    })
  })

  const recorded = (value: string) =>
    parse({ type: "card_error", network_decline_code: value })?.diagnostics?.metadata?.[
      "networkDeclineCode"
    ]

  it("records a short code of one to thirty-two safe characters", () => {
    for (const value of ["5", "51", "a_b.c-1", "x".repeat(32)]) expect(recorded(value)).toBe(value)
  })

  it("records nothing when any part of the code is unsafe", () => {
    for (const value of [" 51", "51 ", "!", "x".repeat(33)]) expect(recorded(value)).toBeUndefined()
  })
})

describe("stripe parameter names", () => {
  const fields = (param: string) => parse({ type: "invalid_request_error", param })?.fields

  it("publishes a safe name", () => {
    expect(fields("items[0].price")).toEqual([{ path: ["items", "0", "price"], code: "invalid" }])
  })

  it("publishes nothing when the start or the end of the name is unsafe", () => {
    for (const param of ["bad name", "<name", "name>", "x".repeat(101)])
      expect(fields(param), param).toBeUndefined()
  })
})
