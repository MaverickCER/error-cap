import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import { defineError, normalizeError, type NormalizedError } from "../src/index.js"
import {
  isProblemDetails,
  toHttpResponse,
  toProblemDetails,
  toProblemResponse,
} from "../src/http/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import { planErrorReport } from "../src/report-plan/index.js"
import { createErrorReport, renderErrorReportMarkdown } from "../src/report/index.js"

const Missing = defineError({
  namespace: "HTTPH",
  code: "MISSING",
  category: "not-found",
  publicMessage: "It is missing.",
  troubleshooting: null,
  httpStatus: 404,
})
const NoBody = defineError({
  namespace: "HTTPH",
  code: "NOBODY",
  category: "unknown",
  publicMessage: "No body.",
  troubleshooting: null,
  httpStatus: 204,
})
const built = (): NormalizedError => buildError(Missing, {})

const unsafeStatus = (): readonly number[] => [100, 101, 199, 204, 205, 304]

describe("a status that cannot carry a body is refused by name", () => {
  it.each(unsafeStatus())("toHttpResponse and toProblemDetails refuse %i", (status) => {
    expect(() => toHttpResponse(built(), { status })).toThrow(RangeError)
    expect(() => toHttpResponse(built(), { status })).toThrow(String(status))
    expect(() => toProblemDetails(built(), { status })).toThrow(RangeError)
    expect(() => toProblemDetails(built(), { status: () => status })).toThrow(String(status))
  })
  it("toProblemResponse refuses a hand-made problem with a body-less status", () => {
    const problem = { ...toProblemDetails(built(), { status: 404 }), status: 204 }
    expect(isProblemDetails(problem)).toBe(true)
    expect(() => toProblemResponse(problem)).toThrow(RangeError)
    expect(() => toProblemResponse(problem)).toThrow("204")
  })
  it("still accepts 200 and 599, and refuses values outside 100 to 599", () => {
    expect(toHttpResponse(built(), { status: 200 }).status).toBe(200)
    expect(toHttpResponse(built(), { status: 599 }).status).toBe(599)
    for (const status of [0, -1, 600, 1.5, Number.NaN]) {
      expect(() => toHttpResponse(built(), { status })).toThrow(RangeError)
    }
  })
})

describe("the status comes from the definition when the options leave it out", () => {
  const send = toHttpResponse as (e: unknown, o?: unknown) => { status: number }
  const problem = toProblemDetails as (e: unknown, o?: unknown) => { status: number }
  it("uses the definition's httpStatus from the definitions option", () => {
    expect(send(built(), { definitions: [Missing] }).status).toBe(404)
    expect(problem(built(), { definitions: [Missing] }).status).toBe(404)
  })
  it("uses the core definitions without any option", () => {
    expect(send(normalizeError(new Error("x"))).status).toBe(500)
    expect(problem(normalizeError(new Error("x"))).status).toBe(500)
  })
  it("gives 500 for a definition the options do not know, for an unbuilt value and for a body-less definition status", () => {
    expect(send(built()).status).toBe(500)
    expect(send({ forged: true }).status).toBe(500)
    expect(send(buildError(NoBody, {}), { definitions: [NoBody] }).status).toBe(500)
  })
  it("lets an explicit status win", () => {
    expect(send(built(), { definitions: [Missing], status: 418 }).status).toBe(418)
    expect(send(built(), { definitions: [Missing], status: () => 409 }).status).toBe(409)
  })
  it("never throws without options, whatever the value", () => {
    for (const value of [undefined, null, 1, "x", {}, [], Symbol("s")]) {
      expect(() => send(value)).not.toThrow()
      expect(() => problem(value)).not.toThrow()
    }
  })
})

describe("normalizeHttpResponse never throws on a bad status", () => {
  it.each([0, -5, 99, 600, 200.5, Number.NaN, "500", null, undefined])("status %s", (status) => {
    const run = (): NormalizedError =>
      normalizeHttpResponse({ status: status as number, body: { message: "x" } })
    expect(run).not.toThrow()
    expect(run().identity.code).toBe("CORE.UNKNOWN")
    expect(JSON.stringify(run().diagnostics)).not.toContain('"status":0')
  })
  it("keeps a good status in diagnostics", () => {
    const e = normalizeHttpResponse({ status: 503 })
    expect(e.diagnostics?.metadata?.["http"]).toEqual({ status: 503 })
  })
})

describe("the instance member holds no control character and has a length cap", () => {
  const withInstance = (instance: string) =>
    toProblemDetails(built(), { status: 404, instance }).instance
  it("removes CR, LF, U+2028, U+2029 and other controls", () => {
    const out = withInstance("/orders/1\r\nSet-Cookie: a=b\u2028\u2029\u0000\u007f\u0085x") ?? ""
    // eslint-disable-next-line no-control-regex -- control characters are what this pattern looks for
    expect(out).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/)
    expect(out).toContain("/orders/1")
  })
  it("cuts at 2048 characters and leaves out an instance that is empty after cleaning", () => {
    expect((withInstance(`/${"a".repeat(5000)}`) ?? "").length).toBe(2048)
    expect(toProblemDetails(built(), { status: 404, instance: "\r\n" })).not.toHaveProperty(
      "instance",
    )
  })
  it("cleans the typeBase the same way", () => {
    const type = toProblemDetails(built(), { status: 404, typeBase: "https://e.test/\r\n" }).type
    expect(type).toBe("https://e.test/HTTPH.MISSING")
  })
})

describe("error responses are not cached by default", () => {
  it("toHttpResponse and toProblemResponse send cache-control: no-store", () => {
    expect(toHttpResponse(built(), { status: 404 }).headers["cache-control"]).toBe("no-store")
    const problem = toProblemDetails(built(), { status: 404 })
    expect(toProblemResponse(problem).headers["cache-control"]).toBe("no-store")
  })
  it("a string replaces it and false leaves it out", () => {
    const given = built()
    expect(
      toHttpResponse(given, { status: 404, cacheControl: "private, max-age=5" }).headers[
        "cache-control"
      ],
    ).toBe("private, max-age=5")
    expect(toHttpResponse(given, { status: 404, cacheControl: false }).headers).not.toHaveProperty(
      "cache-control",
    )
    const problem = toProblemDetails(given, { status: 404 })
    expect(toProblemResponse(problem, { cacheControl: false }).headers).not.toHaveProperty(
      "cache-control",
    )
    expect(
      toProblemResponse(problem, { cacheControl: "no-cache\r\nX: y" }).headers["cache-control"],
    ).not.toMatch(/[\r\n]/)
  })
})

describe("the generated ERRORS.md index escapes text like the per-code pages", () => {
  const Evil = defineError({
    namespace: "EVIL",
    code: "BAD",
    category: "unknown",
    title: "<img src=x onerror=alert(1)>",
    publicMessage: "[click](javascript:alert(1)) <script>x</script> *bold* `tick`\u2028# Heading",
    troubleshooting: { action: "fix-input", text: "<b>x</b>\n| a | b |" },
    developerFix: "<iframe></iframe>\r\n## Injected",
  })
  it("holds no raw HTML, link or heading from a definition", () => {
    const text = renderErrorReportMarkdown(createErrorReport({ package: "p<x>", sources: [Evil] }))
    expect(text).not.toMatch(/(^|[^\\])<(img|script|iframe|b)\b/)
    expect(text).not.toMatch(/(^|[^\\])\]\(javascript:/)
    expect(text).not.toMatch(/^#{2,} /m)
    expect(text.split("\n").filter((l) => l.includes("EVIL.BAD")).length).toBe(1)
    expect(text).not.toMatch(/[\u2028\u2029]/)
  })
  it("planErrorReport gives the same index text", () => {
    const index = planErrorReport({ package: "p", sources: [Evil] }).files.find(
      (f) => f.path === "ERRORS.md",
    )
    expect(index?.text).not.toMatch(/(^|[^\\])<(img|script|iframe|b)\b/)
  })
})
