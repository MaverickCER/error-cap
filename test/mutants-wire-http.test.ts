import { beforeEach, describe, expect, it, vi } from "vitest"
import type { NormalizedError } from "../src/index.js"

// The modules are loaded again inside each test, so module-level tables and patterns are built while
// the test runs and not once for the whole file.
async function load() {
  vi.resetModules()
  const [core, built, http] = await Promise.all([
    import("../src/index.js"),
    import("../src/build-error/index.js"),
    import("../src/http/index.js"),
  ])
  const Named = core.defineError({
    namespace: "WIREH",
    code: "NAMED",
    category: "not-found",
    publicMessage: "Order {name} is missing.",
    troubleshooting: null,
    parameters: { name: { type: "text", reason: "test" } },
    httpStatus: 404,
  })
  const withId = (correlationId: string): NormalizedError =>
    built.buildError(Named, { parameters: { name: "A" } }, { context: { correlationId } })
  const plain = (): NormalizedError => built.buildError(Named, { parameters: { name: "A" } })
  return { ...core, ...built, ...http, Named, withId, plain }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

const POLICY = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox"
const BASE = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
  "content-security-policy": POLICY,
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
}

describe("correlation header names", () => {
  const send = (correlationHeader: string) =>
    m.toHttpResponse(m.withId("id-1"), { correlationHeader }).headers

  it("sends a header only for a whole HTTP token", () => {
    expect(send("x-id")).toEqual({ ...BASE, "x-id": "id-1" })
    expect(send("bad name")).toEqual(BASE)
    expect(send("name bad:")).toEqual(BASE)
    expect(send(":x-id")).toEqual(BASE)
    expect(send("x-id:")).toEqual(BASE)
  })

  it("refuses every reserved name, so the framing headers stay as they are", () => {
    for (const name of [
      "set-cookie",
      "connection",
      "keep-alive",
      "transfer-encoding",
      "upgrade",
      "proxy-connection",
      "te",
      "trailer",
      "location",
      "cache-control",
      "strict-transport-security",
      "referrer-policy",
      "x-content-type-options",
      "content-type",
      "content-disposition",
      "access-control-allow-origin",
      "Content-Length",
    ])
      expect(send(name), name).toEqual(BASE)
  })

  it("allows a name that only contains a reserved name", () => {
    for (const name of ["x-location", "location-x", "x-te", "te-x", "x-content-id"])
      expect(send(name), name).toEqual({ ...BASE, [name]: "id-1" })
  })
})

describe("header text", () => {
  it("turns control characters into spaces and trims", () => {
    const response = m.toHttpResponse(m.plain(), { cacheControl: " \u0001a\u0002b  " })
    expect(response.headers["cache-control"]).toBe("a b")
  })

  it("has the sandbox policy on both kinds of response", () => {
    expect(m.toHttpResponse(m.plain()).headers["content-security-policy"]).toBe(POLICY)
    const problem = m.toProblemDetails(m.plain())
    expect(m.toProblemResponse(problem).headers["content-security-policy"]).toBe(POLICY)
  })

  it("sends retry-after in seconds", () => {
    const error = m.buildError(m.Named, { retry: { retryable: true, retryAfterMs: 1500 } })
    expect(m.toHttpResponse(error).headers["retry-after"]).toBe("2")
  })
})

describe("chosen statuses", () => {
  it("refuses every status without a body", () => {
    for (const status of [100, 199, 204, 205, 304])
      expect(() => m.toHttpResponse(m.plain(), { status })).toThrow(
        `status ${status} carries no body`,
      )
  })
})

describe("options that are not an object", () => {
  it("count as no options", () => {
    for (const settings of [null, undefined, "text", 4]) {
      expect(m.toHttpResponse(m.plain(), settings as never).status).toBe(500)
      expect(m.toProblemDetails(m.plain(), settings as never).status).toBe(500)
    }
    const callable = Object.assign(() => undefined, { status: 410 })
    expect(m.toHttpResponse(m.plain(), callable as never).status).toBe(500)
  })
})

describe("instance URIs", () => {
  const instance = (value: string) => m.toProblemDetails(m.plain(), { instance: value }).instance

  it("drops a scheme that runs content, with or without leading space", () => {
    expect(instance("javascript:alert(1)")).toBeUndefined()
    expect(instance("  javascript:alert(1)")).toBeUndefined()
    expect(instance("data:text/html,x")).toBeUndefined()
  })

  it("keeps a path that only mentions such a scheme", () => {
    expect(instance("/a/javascript:b")).toBe("/a/javascript:b")
    expect(instance("xjavascript:b")).toBe("xjavascript:b")
  })
})

describe("problem details members", () => {
  it("refuses every declared or unsafe extension name", () => {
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
      const extensions = JSON.parse(`{"${name}":1}`) as Record<string, number>
      expect(() => m.toProblemDetails(m.plain(), { extensions }), name).toThrow(
        `The extension name "${name}" is reserved or unsafe.`,
      )
    }
  })

  it("titles each status with its phrase", () => {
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
    for (const [status, title] of Object.entries(phrases))
      expect(m.toProblemDetails(m.plain(), { status: Number(status) }).title).toBe(title)
  })

  it("publishes the schema of the body", () => {
    expect(m.problemDetailsSchema).toEqual({
      type: "object",
      required: ["type", "title", "status", "detail", "code", "category", "retryable"],
      properties: {
        type: { type: "string" },
        title: { type: "string" },
        status: { type: "integer", minimum: 100, maximum: 599 },
        detail: { type: "string" },
        instance: { type: "string" },
        code: {
          type: "string",
          pattern: "^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*\\.[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$",
        },
        category: { type: "string" },
        messageId: { type: "string" },
        nextStep: {
          type: "object",
          required: ["action"],
          properties: { action: { type: "string" }, text: { type: "string" } },
        },
        parameters: {
          type: "object",
          additionalProperties: { type: ["string", "number", "boolean"] },
        },
        errors: {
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
        },
        retryAfterSeconds: { type: "integer", minimum: 0 },
        retryable: { oneOf: [{ type: "boolean" }, { const: "unknown" }] },
      },
      additionalProperties: true,
    })
  })

  it("recognizes a body with every optional member", () => {
    const problem = m.toProblemDetails(m.plain())
    expect(m.isProblemDetails(problem)).toBe(true)
    expect(
      m.isProblemDetails({
        ...problem,
        instance: "/x",
        messageId: "a.b",
        parameters: { name: "A" },
        nextStep: { action: "wait" },
        errors: [],
        retryAfterSeconds: 1,
      }),
    ).toBe(true)
    expect(m.isProblemDetails({ ...problem, instance: 1 })).toBe(false)
  })
})

describe("titles of a status with no phrase", () => {
  it("names the class of the status", () => {
    const title = (status: number) => m.toProblemDetails(m.plain(), { status }).title
    expect([399, 418, 499, 599].map(title)).toEqual([
      "Error",
      "Client Error",
      "Client Error",
      "Server Error",
    ])
  })
})

describe("content-language", () => {
  const language = (locale: unknown) =>
    m.toProblemResponse(m.toProblemDetails(m.plain()), { locale: locale as string }).headers[
      "content-language"
    ]

  it("sends a language tag", () => {
    for (const locale of ["en", "fil", "en-GB", "zh-Hant-TW", "de-CH-1901"])
      expect(language(locale)).toBe(locale)
  })

  it("sends nothing for anything else", () => {
    for (const locale of ["1en", "en!", "e", "en-", "en-!!", "", 5, null, ["en"], undefined])
      expect(language(locale)).toBeUndefined()
  })
})
