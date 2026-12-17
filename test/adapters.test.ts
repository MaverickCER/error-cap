import { createNormalizer, normalizeError } from "./full.js"
import { markBuilt } from "../src/built/index.js"
import { describe, expect, it } from "vitest"
import { defineError, enrichError, serializeError } from "../src/index.js"
import { createStripeErrorParser, stripeErrors } from "../src/stripe/index.js"
import { createFetchErrorParser, normalizeHttpResponse } from "../src/fetch/index.js"
import { createDatabaseErrorParser } from "../src/database/index.js"
import {
  createStandardSchemaParser,
  normalizeValidationIssues,
} from "../src/standard-schema/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

describe("stripe", () => {
  const n = createNormalizer({ parsers: [createStripeErrorParser()] })
  const body = {
    error: {
      raw: {},
      type: "card_error",
      code: "card_declined",
      decline_code: "insufficient_funds",
      message: "Your card has insufficient funds. card 4242424242424242",
      param: "card",
      payment_intent: { id: "pi_1" },
      request_id: "req_1",
    },
  }
  it("maps a raw body by decline code and keeps provider data in diagnostics only", () => {
    const e = n.normalize(body)
    expect(e.identity.code).toBe("STRIPE.INSUFFICIENT_FUNDS")
    expect(e.category).toBe("payment")
    expect(e.retry.retryable).toBe(false)
    expect(e.diagnostics?.provider).toBe("stripe")
    expect(e.diagnostics?.metadata).toMatchObject({
      declineCode: "insufficient_funds",
      paymentIntentId: "pi_1",
      requestId: "req_1",
    })
    expect(JSON.stringify(serializeError(e))).not.toMatch(/4242|pi_1|insufficient funds/)
    expect(JSON.stringify(e)).not.toContain("4242424242424242")
  })
  it("maps SDK-shaped errors", () => {
    const sdk = Object.assign(new Error("x"), {
      raw: {},
      type: "StripeRateLimitError",
      rawType: "rate_limit_error",
      statusCode: 429,
    })
    const e = n.normalize(sdk)
    expect(e.identity.code).toBe("STRIPE.RATE_LIMITED")
    expect(e.retry).toEqual({ retryable: true, reason: "provider-backoff" })
    expect(
      n.normalize(Object.assign(new Error("x"), { raw: {}, type: "StripeIdempotencyError" })).retry
        .retryable,
    ).toBe(false)
  })
  it("does not treat every Stripe error as a payment failure", () => {
    const e = n.normalize({
      error: {
        raw: {},
        type: "invalid_request_error",
        code: "resource_missing",
        param: "customer",
      },
    })
    expect(e.category).toBe("not-found")
    expect(
      n.normalize({ error: { raw: {}, type: "invalid_request_error", param: "amount" } }).public
        .fields,
    ).toEqual([{ path: ["amount"], code: "invalid" }])
  })
  it("keeps unknown Stripe codes without inventing meaning, and ignores messages", () => {
    const e = n.normalize({ error: { type: "weird_new_error", code: "x" } })
    expect(e.identity.code).toBe("CORE.UNKNOWN")
    const m = n.normalize({ message: "card_declined insufficient_funds" })
    expect(m.identity.code).toBe("CORE.UNKNOWN")
    const known = n.normalize({ error: { raw: {}, type: "card_error", code: "brand_new_code" } })
    expect(known.identity.code).toBe("STRIPE.CARD_ERROR")
    expect(known.diagnostics?.originalCode).toBe("brand_new_code")
  })
  it("lets the app map to its own identity", () => {
    const own = defineError({
      namespace: "PAYMENT",
      code: "INSUFFICIENT_FUNDS",
      category: "payment",
      publicMessage: "No.",
      troubleshooting: null,
    })
    const e = createNormalizer({
      parsers: [createStripeErrorParser({ overrides: { insufficient_funds: own } })],
    }).normalize(body)
    expect(e.identity.code).toBe("PAYMENT.INSUFFICIENT_FUNDS")
    expect(Object.keys(stripeErrors).length).toBeGreaterThan(10)
  })
  it("ignores unsafe param names publicly", () => {
    const e = n.normalize({ error: { raw: {}, type: "invalid_request_error", param: "a b; drop" } })
    expect(e.public.fields).toBeUndefined()
  })
})

describe("fetch", () => {
  const n = createNormalizer({ parsers: [createFetchErrorParser()] })
  it("recognizes network errors by code on the cause, never the message", () => {
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }),
    })
    const e = n.normalize(refused)
    expect(e.identity.code).toBe("NETWORK.CONNECTION_REFUSED")
    expect(e.causes).toHaveLength(1)
    expect(n.normalize(new TypeError("fetch failed")).identity.code).toBe("CORE.UNKNOWN")
    expect(
      n.normalize(Object.assign(new Error("x"), { code: "UND_ERR_HEADERS_TIMEOUT" })).category,
    ).toBe("timeout")
    expect(n.normalize(Object.assign(new Error("x"), { code: "UND_ERR_ABORTED" })).category).toBe(
      "cancellation",
    )
  })
  it("status alone sets neither category nor retryability", () => {
    for (const status of [400, 401, 404, 429, 500, 503]) {
      const e = normalizeHttpResponse({ status })
      expect(e.category).toBe("unknown")
      expect(e.retry.retryable).toBe("unknown")
      expect(e.diagnostics?.metadata).toMatchObject({ http: { status } })
    }
  })
  it("normalizes the body through provider parsers and reads Retry-After", () => {
    const e = normalizeHttpResponse(
      {
        status: 429,
        statusText: "Too Many",
        headers: { "Retry-After": "7", authorization: "Bearer x" },
        body: { error: { raw: {}, type: "rate_limit_error" } },
      },
      { parsers: [createStripeErrorParser()] },
    )
    expect(e.identity.code).toBe("STRIPE.RATE_LIMITED")
    expect(e.retry).toEqual({ retryable: true, reason: "provider-backoff", retryAfterMs: 7000 })
    expect(JSON.stringify(e)).not.toContain("Bearer")
  })
  it("reads Headers-like objects and date form with an injected clock", () => {
    const headers = {
      get: (k: string) => (k === "retry-after" ? "Thu, 01 Jan 2026 00:00:10 GMT" : null),
    }
    const e = normalizeHttpResponse(
      { status: 503, headers },
      { now: () => Date.parse("2026-01-01T00:00:00Z") },
    )
    expect(e.retry.retryAfterMs).toBe(10_000)
    expect(e.retry.retryable).toBe("unknown")
    expect(normalizeHttpResponse({ status: 503, headers }).retry.retryAfterMs).toBeUndefined()
    expect(
      normalizeHttpResponse({
        status: 503,
        headers: {
          get: () => {
            throw new Error("x")
          },
        },
      }).retry.retryAfterMs,
    ).toBeUndefined()
  })
  it("leaves an invalid status out of the diagnostics", () => {
    for (const status of [99, 600, 1.5, NaN]) {
      expect(() => normalizeHttpResponse({ status })).not.toThrow()
      expect(normalizeHttpResponse({ status }).diagnostics?.metadata?.["http"]).toEqual({})
    }
  })
})

describe("database", () => {
  it("maps postgres errors only with matching shape and driver", () => {
    const n = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "postgres" })] })
    const unique = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
      severity: "ERROR",
      constraint: "users_email_key",
      table: "users",
      detail: "Key (email)=(a@b.c) exists.",
      query: "SELECT secret",
    })
    const e = n.normalize(unique)
    expect(e.identity.code).toBe("DATABASE.UNIQUE_VIOLATION")
    expect(e.diagnostics?.metadata).toMatchObject({
      driver: "postgres",
      constraint: "users_email_key",
      table: "users",
    })
    expect(JSON.stringify(e)).not.toMatch(/a@b\.c|SELECT secret/)
    expect(
      n.normalize(Object.assign(new Error("x"), { code: "40P01", severity: "ERROR" })).retry
        .retryable,
    ).toBe(true)
    expect(
      n.normalize(Object.assign(new Error("x"), { code: "08006", severity: "FATAL" })).identity
        .code,
    ).toBe("DATABASE.CONNECTION_FAILED")
    expect(n.normalize({ code: "23505" }).identity.code).toBe("CORE.UNKNOWN")
    expect(
      n.normalize(Object.assign(new Error("x"), { code: "99999", severity: "ERROR" })).identity
        .code,
    ).toBe("CORE.UNKNOWN")
  })
  it("maps sqlite and mysql", () => {
    const s = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "sqlite" })] })
    expect(
      s.normalize(Object.assign(new Error("x"), { code: "SQLITE_CONSTRAINT_UNIQUE" })).identity
        .code,
    ).toBe("DATABASE.UNIQUE_VIOLATION")
    expect(s.normalize(Object.assign(new Error("x"), { code: "SQLITE_BUSY" })).category).toBe(
      "unavailable",
    )
    const m = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "mysql" })] })
    expect(
      m.normalize(Object.assign(new Error("x"), { code: "ER_DUP_ENTRY", errno: 1062 })).identity
        .code,
    ).toBe("DATABASE.UNIQUE_VIOLATION")
    expect(m.normalize(Object.assign(new Error("x"), { code: "ER_DUP_ENTRY" })).identity.code).toBe(
      "CORE.UNKNOWN",
    )
  })
  it("redacts connection strings in messages", () => {
    const n = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "postgres" })] })
    const e = n.normalize(
      Object.assign(new Error("connect failed " + "postgres" + "://app:hunter2@db:5432/x"), {
        code: "08006",
        severity: "FATAL",
      }),
    )
    expect(JSON.stringify(e)).not.toContain("hunter2")
  })
})

describe("standard schema", () => {
  const issues = [
    { message: "Expected string, got user@example.com", path: ["email"] },
    { message: "bad", path: [{ key: "items" }, 0, "name"] },
    { message: "no path" },
    { nope: true },
  ]
  it("keeps paths publicly and messages in diagnostics only", () => {
    const e = normalizeValidationIssues(issues, { diagnostics: "full" })
    expect(e.identity.code).toBe("VALIDATION.INVALID_INPUT")
    expect(e.public.fields).toEqual([
      { path: ["email"], code: "invalid" },
      { path: ["items", 0, "name"], code: "invalid" },
      { path: [], code: "invalid" },
    ])
    expect(JSON.stringify(serializeError(e))).not.toContain("user@example.com")
    expect(JSON.stringify(e.diagnostics)).toContain("Expected string")
  })
  it("bounds issues and records truncation", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ message: `m${i}`, path: [i] }))
    const e = normalizeValidationIssues(many)
    expect(e.public.fields?.length).toBe(50)
    expect(e.truncated).toContainEqual({ kind: "validation-issues", omitted: 30 })
  })
  it("recognizes failure results by shape and rejects malformed ones", () => {
    const n = createNormalizer({ parsers: [createStandardSchemaParser()] })
    expect(n.normalize({ issues: [{ message: "x" }] }).category).toBe("validation")
    for (const bad of [
      { issues: [] },
      { issues: "x" },
      { issues: [{ nope: 1 }] },
      { issues: [null] },
    ])
      expect(n.normalize(bad).category).toBe("unknown")
  })
})

describe("http transport", () => {
  it("builds a public-only response using the caller's status policy", () => {
    const e = enrichError(normalizeError(new Error("secret password=abc")), {
      correlationId: "c-1",
    })
    const r = toHttpResponse(e, { status: () => 500, correlationHeader: "X-Correlation-Id" })
    expect(r.status).toBe(500)
    expect(r.headers["x-correlation-id"]).toBe("c-1")
    expect(JSON.stringify(r.body)).not.toMatch(/diagnostics|abc|secret/)
    expect(() => toHttpResponse(e, { status: 42 })).toThrow(RangeError)
    const retrying = markBuilt({
      ...e,
      retry: { retryable: true as const, retryAfterMs: 1500 },
    })
    expect(toHttpResponse(retrying, { status: 503 }).headers["retry-after"]).toBe("2")
  })
})

describe("toProblemDetails (RFC 9457)", () => {
  it("builds public-only problem details", () => {
    const e = normalizeError(new Error("secret jane@example.com"))
    const p = toProblemDetails(e, {
      status: 500,
      typeBase: "https://example.com/errors/",
      instance: "/orders/1",
    })
    expect(p).toMatchObject({
      type: "https://example.com/errors/CORE.UNKNOWN",
      status: 500,
      instance: "/orders/1",
      code: "CORE.UNKNOWN",
    })
    expect(JSON.stringify(p)).not.toMatch(/secret|jane/)
    expect(toProblemDetails(e, { status: () => 503 }).type).toBe("about:blank")
    expect(() => toProblemDetails(e, { status: 42 })).toThrow(RangeError)
  })
})

describe("stripe status codes", () => {
  it("maps 401 and 429 by HTTP status, as the current API reports them", () => {
    const n = createNormalizer({ parsers: [createStripeErrorParser()] })
    expect(
      n.normalize({ raw: {}, type: "invalid_request_error", statusCode: 429 }).identity.code,
    ).toMatch(/RATE_LIMITED/)
    expect(
      n.normalize({ raw: {}, type: "invalid_request_error", statusCode: 401 }).identity.code,
    ).toMatch(/AUTHENTICATION_FAILED/)
  })
})

describe("undici codes", () => {
  it("maps socket and closed failures found on the cause", () => {
    const n = createNormalizer({ parsers: [createFetchErrorParser()] })
    const e = new TypeError("fetch failed", {
      cause: Object.assign(new Error("x"), { code: "UND_ERR_SOCKET" }),
    })
    expect(n.normalize(e).identity.code).toMatch(/CONNECTION_RESET/)
  })
})
