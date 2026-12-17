import { describe, expect, it, vi } from "vitest"
import {
  CORE_INTERNAL_DEFECT,
  CORE_INVALID_INPUT,
  coreErrors,
  defineError,
  err,
  errorDocsUrl,
  fail,
  internalDefect,
  isError,
  isErr,
  isErrorCode,
  isOk,
  normalizeErrorsBaseUrl,
  ok,
  unwrapOr,
} from "../src/index.js"
import { markBuilt } from "../src/built/index.js"
import { isProblemDetails, toProblemDetails, toProblemResponse } from "../src/http/index.js"

const Missing = defineError({
  namespace: "APP",
  code: "MISSING",
  category: "not-found",
  publicMessage: "No such order.",
  troubleshooting: null,
  retry: { retryable: false },
})

const failure = fail(Missing, { details: { orderId: "o1" } })[1]

describe("ok and err", () => {
  it("builds frozen pairs", () => {
    expect(ok(1)).toEqual([1, undefined])
    expect(ok(undefined)).toEqual([undefined, undefined])
    expect(err(failure)).toEqual([undefined, failure])
    expect(Object.isFrozen(ok(1))).toBe(true)
    expect(Object.isFrozen(err(failure))).toBe(true)
  })

  it.each([undefined, null, "boom", new Error("boom"), {}])(
    "answers invalid input when err is given %s",
    (value) => {
      const [data, error] = err(value as never)
      expect(data).toBeUndefined()
      expect(isError(error, CORE_INVALID_INPUT)).toBe(true)
    },
  )
})

describe("fail", () => {
  it("returns the definition's error with its public details", () => {
    expect(failure.identity.code).toBe("APP.MISSING")
    expect(failure.public.message).toBe("No such order.")
    expect(failure.diagnostics?.metadata).toEqual({ orderId: "o1" })
    expect(failure.retry.retryable).toBe(false)
  })

  it("passes normalization options on", () => {
    const [, error] = fail(Missing, {}, { context: { requestId: "r1" } })
    expect(error.context?.requestId).toBe("r1")
  })

  it("never throws when the definition has a failing create", () => {
    const broken = {
      ...Missing,
      create: () => {
        throw new Error("no")
      },
    }
    expect(() => fail(broken)).not.toThrow()
    expect(fail(broken)[1].identity.code).toBe("APP.MISSING")
  })
})

describe("internalDefect", () => {
  it("returns CORE.INTERNAL_DEFECT and keeps what was thrown as the cause", () => {
    const [data, error] = internalDefect(new Error("impossible"))
    expect(data).toBeUndefined()
    expect(isError(error, CORE_INTERNAL_DEFECT)).toBe(true)
    // Only the type of the cause is kept, never its text.
    expect(error.causes[0]?.diagnostics?.thrownType).toBe("Error")
    expect(error.causes[0]?.diagnostics?.message).toBeUndefined()
    expect(coreErrors.INTERNAL_DEFECT).toBe(CORE_INTERNAL_DEFECT)
  })

  it("has no cause when nothing was thrown", () => {
    expect(internalDefect()[1].causes).toEqual([])
  })
})

describe("reading a result", () => {
  it("tells success from failure", () => {
    expect(isOk(ok(1))).toBe(true)
    expect(isErr(ok(1))).toBe(false)
    expect(isOk(err(failure))).toBe(false)
    expect(isErr(err(failure))).toBe(true)
  })

  it("answers false for something that is not a pair", () => {
    for (const value of [undefined, null, 1, {}]) {
      expect(isOk(value as never)).toBe(false)
      expect(isErr(value as never)).toBe(false)
    }
  })

  it("never throws on a pair that cannot be read", () => {
    const hostile = new Proxy([], {
      get: () => {
        throw new Error("no")
      },
    })
    expect(isOk(hostile as never)).toBe(false)
    expect(isErr(hostile as never)).toBe(false)
    const error = new Proxy(
      {},
      {
        get: () => {
          throw new Error("no")
        },
      },
    )
    expect(err(error as unknown as ReturnType<typeof internalDefect>[1])[1].identity.code).toBe(
      "CORE.INVALID_INPUT",
    )
  })

  it("gives the data, or the fallback", () => {
    expect(unwrapOr(ok(1), 2)).toBe(1)
    expect(unwrapOr(err(failure), 2)).toBe(2)
    expect(unwrapOr(undefined as never, 2)).toBe(2)
  })
})

describe("error codes", () => {
  it.each(["APP.MISSING", "CORE.UNKNOWN", "MY_APP2.TOO_MANY_1"])("accepts %s", (code) => {
    expect(isErrorCode(code)).toBe(true)
  })

  it.each([
    "app.missing",
    "APP",
    "APP.",
    ".MISSING",
    "APP.MISSING.MORE",
    "result/timeout",
    `${"A".repeat(33)}.B`,
    `A.${"B".repeat(65)}`,
    "APP.MISSING\n",
    7,
    undefined,
  ])("rejects %j", (code) => {
    expect(isErrorCode(code)).toBe(false)
  })

  it("can be limited to namespaces", () => {
    expect(isErrorCode("APP.MISSING", ["APP"])).toBe(true)
    expect(isErrorCode("APP.MISSING", ["CORE"])).toBe(false)
  })
})

describe("docs URLs", () => {
  it.each([
    ["HTTPS://Example.COM/errors//", "https://example.com/errors"],
    ["http://localhost:3000", "http://localhost:3000"],
  ])("cleans %s", (base, clean) => {
    expect(normalizeErrorsBaseUrl(base)).toEqual([clean, undefined])
  })

  it.each([
    "",
    "/errors",
    "ftp://example.com",
    "https://example.com/?a=1",
    "https://example.com/?",
    "https://example.com/#x",
    "https://user:pw@example.com",
    7,
  ])("refuses the base %j without repeating it", (base) => {
    const [data, error] = normalizeErrorsBaseUrl(base as string)
    expect(data).toBeUndefined()
    expect(error?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(JSON.stringify(error)).not.toContain("pw@")
  })

  it("says when the runtime has no URL", () => {
    vi.stubGlobal("URL", undefined)
    try {
      expect(normalizeErrorsBaseUrl("https://a.dev")[1]?.identity.code).toBe(
        "CORE.UNSUPPORTED_RUNTIME",
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("joins the base and the code", () => {
    expect(errorDocsUrl("APP.MISSING", "https://a.dev/errors/")).toEqual([
      "https://a.dev/errors/APP.MISSING",
      undefined,
    ])
    expect(errorDocsUrl("../x", "https://a.dev")[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(errorDocsUrl("APP.MISSING", "nope")[1]?.identity.code).toBe("CORE.INVALID_INPUT")
  })
})

describe("problem details", () => {
  const problem = toProblemDetails(failure, { status: 404 })

  it("recognizes what toProblemDetails builds, also after JSON", () => {
    expect(isProblemDetails(problem)).toBe(true)
    expect(isProblemDetails(JSON.parse(JSON.stringify(problem)))).toBe(true)
  })

  it.each([
    ["nothing", undefined],
    ["a string", "problem"],
    ["a list", []],
    ["no type", { ...problem, type: undefined }],
    ["no title", { ...problem, title: 1 }],
    ["a bad status", { ...problem, status: 99 }],
    ["a text status", { ...problem, status: "404" }],
    ["no code", { ...problem, code: undefined }],
    ["no category", { ...problem, category: undefined }],
    ["a bad retryable", { ...problem, retryable: "yes" }],
    ["a bad detail", { ...problem, detail: 1 }],
    ["a bad instance", { ...problem, instance: 1 }],
    [
      "a throwing getter",
      Object.defineProperty({ ...problem }, "status", {
        get: () => {
          throw new Error("no")
        },
      }),
    ],
  ])("rejects %s", (_name, value) => {
    expect(isProblemDetails(value)).toBe(false)
  })

  it("carries the retry delay in seconds", () => {
    const limited = markBuilt({
      ...failure,
      retry: { retryable: true as const, retryAfterMs: 1500 },
    })
    const body = toProblemDetails(limited, { status: 429 })
    expect(body.retryAfterSeconds).toBe(2)
    expect(toProblemResponse(body).headers["retry-after"]).toBe("2")
  })

  it("answers an HTTP response as problem+json", () => {
    const response = toProblemResponse(problem, { locale: "de-DE" })
    expect(response.status).toBe(404)
    expect(response.headers).toEqual({
      "content-type": "application/problem+json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
      "content-language": "de-DE",
    })
    expect(response.body).toBe(problem)
  })

  it("leaves out a language that is not a tag", () => {
    const response = toProblemResponse(problem, { locale: "de\r\nx: y" })
    expect(response.headers["content-language"]).toBeUndefined()
  })

  it("refuses to send a body that is not a problem", () => {
    expect(() => toProblemResponse({ status: 200 } as never)).toThrow(TypeError)
  })
})
