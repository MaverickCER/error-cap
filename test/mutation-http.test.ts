import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import { defineError, type NormalizedError } from "../src/index.js"
import {
  httpStatusFrom,
  isProblemDetails,
  problemDetailsSchema,
  toHttpResponse,
  toProblemDetails,
  toProblemResponse,
} from "../src/http/index.js"

const Titled = defineError({
  namespace: "MUTH",
  code: "TITLED",
  category: "not-found",
  title: "Order is missing",
  publicMessage: "Order {name} is missing.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
  httpStatus: 404,
})
const Plain = defineError({
  namespace: "MUTH",
  code: "PLAIN",
  category: "unknown",
  publicMessage: "Plain.",
  troubleshooting: null,
})

const built = (): NormalizedError => buildError(Titled, { parameters: { name: "A1" } })

describe("toHttpResponse", () => {
  it("rejects a status outside 100 to 599, from a number or a function", () => {
    for (const status of [99, 600, 200.5, Number.NaN]) {
      expect(() => toHttpResponse(built(), { status })).toThrow(RangeError)
      expect(() => toHttpResponse(built(), { status: () => status })).toThrow(
        "status must be an integer from 100 to 599.",
      )
    }
    expect(toHttpResponse(built(), { status: 200 }).status).toBe(200)
    expect(toHttpResponse(built(), { status: 599 }).status).toBe(599)
  })

  it("sends the correlation header in lower case and nothing else about the context", () => {
    const withId = buildError(
      Titled,
      { parameters: { name: "A" } },
      { context: { correlationId: "abc-1" } },
    )
    const response = toHttpResponse(withId, { status: 404, correlationHeader: "X-Request-Id" })
    expect(response.headers["x-request-id"]).toBe("abc-1")
    expect(Object.isFrozen(response.headers)).toBe(true)
    expect(response.headers["content-type"]).toBe("application/json; charset=utf-8")
  })

  it("has no context and no diagnostics in the body when there is no correlation id", () => {
    const response = toHttpResponse(built(), { status: 404, correlationHeader: "x-id" })
    expect(response.headers).toEqual({
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    })
    expect(JSON.stringify(response.body)).not.toContain("diagnostics")
    expect(JSON.stringify(response.body)).not.toContain("context")
  })

  it("sends retry-after in whole seconds rounded up, capped at a year, unless turned off", () => {
    const retry = (retryAfterMs: number): NormalizedError =>
      buildError(Titled, { parameters: { name: "A" }, retry: { retryable: true, retryAfterMs } })
    expect(toHttpResponse(retry(1), { status: 503 }).headers["retry-after"]).toBe("1")
    expect(toHttpResponse(retry(1500), { status: 503 }).headers["retry-after"]).toBe("2")
    expect(toHttpResponse(retry(31_536_000_000), { status: 503 }).headers["retry-after"]).toBe(
      "31536000",
    )
    expect(toHttpResponse(retry(31_536_001_000), { status: 503 }).headers["retry-after"]).toBe(
      "31536000",
    )
    expect(
      toHttpResponse(retry(2000), { status: 503, retryAfter: false }).headers,
    ).not.toHaveProperty("retry-after")
    expect(toHttpResponse(built(), { status: 503 }).headers).not.toHaveProperty("retry-after")
  })
})

describe("toProblemDetails", () => {
  it("names the standard phrase of each listed status", () => {
    const phrases: Record<number, string> = {
      400: "Bad Request",
      401: "Unauthorized",
      402: "Payment Required",
      403: "Forbidden",
      404: "Not Found",
      405: "Method Not Allowed",
      406: "Not Acceptable",
      408: "Request Timeout",
      409: "Conflict",
      410: "Gone",
      412: "Precondition Failed",
      413: "Content Too Large",
      415: "Unsupported Media Type",
      422: "Unprocessable Content",
      423: "Locked",
      428: "Precondition Required",
      429: "Too Many Requests",
      500: "Internal Server Error",
      501: "Not Implemented",
      502: "Bad Gateway",
      503: "Service Unavailable",
      504: "Gateway Timeout",
    }
    for (const [status, phrase] of Object.entries(phrases))
      expect(
        toProblemDetails(buildError(Plain), { status: Number(status), retryable: false } as never)
          .title,
      ).toBe(phrase)
  })

  it("names the class of a status that has no phrase", () => {
    const title = (status: number): string =>
      toProblemDetails(buildError(Plain), { status } as never).title
    expect(title(599)).toBe("Server Error")
    expect(title(500 + 0)).toBe("Internal Server Error")
    expect(title(507)).toBe("Server Error")
    expect(title(499)).toBe("Client Error")
    expect(title(418)).toBe("Client Error")
    expect(title(400 + 0)).toBe("Bad Request")
    expect(title(399)).toBe("Error")
    expect(title(200)).toBe("Error")
    expect(title(299)).toBe("Error")
  })

  it("rejects a status outside the range", () => {
    for (const status of [99, 600, 1.5])
      expect(() => toProblemDetails(buildError(Plain), { status } as never)).toThrow(
        "status must be an integer from 100 to 599.",
      )
  })

  it("rejects each reserved extension name, naming it", () => {
    for (const name of [
      "type",
      "title",
      "status",
      "detail",
      "instance",
      "code",
      "category",
      "messageId",
      "nextStep",
      "parameters",
      "errors",
      "retryAfterSeconds",
      "retryable",
      "__proto__",
      "constructor",
      "prototype",
    ]) {
      const extensions = JSON.parse(`{"${name}": 1}`) as Record<string, number>
      expect(() =>
        toProblemDetails(buildError(Plain), { status: 400, extensions } as never),
      ).toThrow(`The extension name "${name}" is reserved or unsafe.`)
    }
    const ok = toProblemDetails(buildError(Plain), {
      status: 400,
      extensions: { traceId: "t" },
    } as never)
    expect(ok).toMatchObject({ traceId: "t" })
  })

  it("uses the definition's title only with both the typeBase and the definitions", () => {
    const run = (extra: object) =>
      toProblemDetails(built(), { status: 404, ...extra } as never).title
    expect(run({ typeBase: "https://e/", definitions: [Titled] })).toBe("Order is missing")
    expect(run({ typeBase: "https://e/" })).toBe("Not Found")
    expect(run({ definitions: [Titled] })).toBe("Not Found")
    expect(run({ typeBase: "https://e/", definitions: [Plain] })).toBe("Not Found")
    expect(run({ typeBase: "https://e/", definitions: [Titled], titles: () => "Mine" })).toBe(
      "Mine",
    )
    expect(run({ typeBase: "https://e/", definitions: [Titled], titles: () => undefined })).toBe(
      "Order is missing",
    )
  })

  it("keeps the nextStep text only when there is one, and the retry seconds capped", () => {
    const withText = buildError(
      defineError({
        namespace: "MUTH",
        code: "STEP",
        category: "unknown",
        publicMessage: "Step.",
        troubleshooting: { action: "contact-support", text: "Own text." },
      }),
    )
    const resolver = {
      resolve: () => ({ message: "m", troubleshooting: { text: "Write to us." } }),
    }
    expect(toProblemDetails(withText, { status: 500, resolver } as never).nextStep).toEqual({
      action: "contact-support",
      text: "Write to us.",
    })
    const noText = buildError(
      defineError({
        namespace: "MUTH",
        code: "STEP2",
        category: "unknown",
        publicMessage: "Step.",
        troubleshooting: { action: "retry", text: "Own text." },
      }),
    )
    const bare = { resolve: () => ({ message: "m" }) }
    const step = toProblemDetails(noText, { status: 500, resolver: bare } as never).nextStep
    expect(step).toEqual({ action: "retry" })
    expect(step).not.toHaveProperty("text")
    expect(Object.isFrozen(step)).toBe(true)
    const capped = buildError(Titled, {
      parameters: { name: "A" },
      retry: { retryable: true, retryAfterMs: 99_999_999_999 },
    })
    expect(toProblemDetails(capped, { status: 503 } as never).retryAfterSeconds).toBe(31_536_000)
  })
})

describe("httpStatusFrom", () => {
  it("validates the fallback", () => {
    for (const fallback of [99, 600, 1.5])
      expect(() => httpStatusFrom([], fallback)).toThrow(
        "fallback must be an integer from 100 to 599.",
      )
    expect(() => httpStatusFrom([], 100)).not.toThrow()
    expect(() => httpStatusFrom([], 599)).not.toThrow()
  })

  it("gives the definition's status, else the fallback, also for values that are not built errors", () => {
    const status = httpStatusFrom([Titled, Plain], 418)
    expect(status(built())).toBe(404)
    expect(status(buildError(Plain))).toBe(418)
    expect(status({} as NormalizedError)).toBe(418)
    expect(status(null as never)).toBe(418)
  })
})

describe("problemDetailsSchema", () => {
  it("describes the problem body", () => {
    const schema = problemDetailsSchema as Record<string, unknown>
    expect(Object.isFrozen(schema)).toBe(true)
    expect(schema["type"]).toBe("object")
    expect(schema["required"]).toEqual([
      "type",
      "title",
      "status",
      "detail",
      "code",
      "category",
      "retryable",
    ])
    expect(schema["additionalProperties"]).toBe(true)
    const p = schema["properties"] as {
      type: unknown
      title: unknown
      status: unknown
      detail: unknown
      instance: unknown
      code: { type: string; pattern: string }
      category: unknown
      messageId: unknown
      nextStep: unknown
      parameters: unknown
      errors: unknown
      retryAfterSeconds: unknown
      retryable: unknown
    }
    expect(p.type).toEqual({ type: "string" })
    expect(p.title).toEqual({ type: "string" })
    expect(p.status).toEqual({ type: "integer", minimum: 100, maximum: 599 })
    expect(p.detail).toEqual({ type: "string" })
    expect(p.instance).toEqual({ type: "string" })
    expect(p.code.type).toBe("string")
    expect(new RegExp(p.code.pattern).test("MUTH.TITLED")).toBe(true)
    expect(new RegExp(p.code.pattern).test("lower.case")).toBe(false)
    expect(p.category).toEqual({ type: "string" })
    expect(p.messageId).toEqual({ type: "string" })
    expect(p.nextStep).toEqual({
      type: "object",
      required: ["action"],
      properties: { action: { type: "string" }, text: { type: "string" } },
    })
    expect(p.parameters).toEqual({
      type: "object",
      additionalProperties: { type: ["string", "number", "boolean"] },
    })
    expect(p.errors).toEqual({
      type: "array",
      items: {
        type: "object",
        required: ["path", "code"],
        properties: {
          path: { type: "array", items: { type: ["string", "integer"] } },
          code: { type: "string" },
          messageId: { type: "string" },
          message: { type: "string" },
        },
      },
    })
    expect(p.retryAfterSeconds).toEqual({ type: "integer", minimum: 0 })
    expect(p.retryable).toEqual({ oneOf: [{ type: "boolean" }, { const: "unknown" }] })
  })
})

describe("isProblemDetails and toProblemResponse", () => {
  const base = {
    type: "about:blank",
    title: "t",
    status: 400,
    detail: "d",
    code: "A.B",
    category: "unknown",
    retryable: false,
  }

  it("checks the optional members", () => {
    expect(isProblemDetails(base)).toBe(true)
    expect(isProblemDetails({ ...base, nextStep: { action: "retry" } })).toBe(true)
    expect(isProblemDetails({ ...base, nextStep: "x" })).toBe(false)
    expect(isProblemDetails({ ...base, nextStep: [] })).toBe(false)
    expect(isProblemDetails({ ...base, nextStep: null })).toBe(false)
    expect(isProblemDetails({ ...base, parameters: [] })).toBe(false)
    expect(isProblemDetails({ ...base, parameters: null })).toBe(false)
    expect(isProblemDetails({ ...base, parameters: { a: 1 } })).toBe(true)
    expect(isProblemDetails({ ...base, errors: {} })).toBe(false)
    expect(isProblemDetails({ ...base, errors: [] })).toBe(true)
    expect(isProblemDetails({ ...base, instance: 5 })).toBe(false)
    expect(isProblemDetails({ ...base, messageId: 5 })).toBe(false)
    expect(isProblemDetails({ ...base, retryAfterSeconds: -1 })).toBe(false)
    expect(isProblemDetails({ ...base, retryAfterSeconds: 1.5 })).toBe(false)
    expect(isProblemDetails({ ...base, retryAfterSeconds: 0 })).toBe(true)
    expect(isProblemDetails({ ...base, status: 99 })).toBe(false)
    expect(isProblemDetails({ ...base, status: 600 })).toBe(false)
    expect(isProblemDetails({ ...base, retryable: "unknown" })).toBe(true)
    expect(isProblemDetails({ ...base, retryable: "yes" })).toBe(false)
    expect(isProblemDetails([base])).toBe(false)
    expect(isProblemDetails(null)).toBe(false)
  })

  it("sets content-language only for a language tag", () => {
    const tag = (locale: string) => toProblemResponse(base, { locale }).headers["content-language"]
    for (const ok of ["en", "en-US", "zh-Hant-TW", "abcdefgh", "en-12345678", "en-a-b-c-d-e-f-g"])
      expect(tag(ok)).toBe(ok)
    for (const bad of [
      "e",
      "abcdefghi",
      "en-",
      "en-123456789",
      "en_US",
      "1n",
      "en-a-b-c-d-e-f-g-h",
      "en-!",
    ])
      expect(tag(bad)).toBeUndefined()
    expect(toProblemResponse(base, {}).headers).not.toHaveProperty("content-language")
    expect(toProblemResponse(base, { locale: "" }).headers).not.toHaveProperty("content-language")
  })

  it("sends retry-after and refuses a body that is not a problem", () => {
    const response = toProblemResponse({ ...base, retryAfterSeconds: 0 })
    expect(response.headers["retry-after"]).toBe("0")
    expect(response.headers["content-type"]).toBe("application/problem+json; charset=utf-8")
    expect(Object.isFrozen(response)).toBe(true)
    expect(Object.isFrozen(response.headers)).toBe(true)
    expect(() => toProblemResponse({ status: 1 } as never)).toThrow(
      "problem must be a problem details object.",
    )
  })
})
