import { describe, expect, it } from "vitest"
import { defineError, fail, normalizeError, toLogProperties } from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

const thrown = (message: string): Error => {
  const e = new Error(message)
  e.stack = `Error: ${message}\n    at x (/app/x.js:1:1)`
  return e
}

describe("toLogProperties escapes line breaks and control characters", () => {
  it.each([
    ["a line feed", "line1\nINFO fake log line", "line1\\nINFO fake log line"],
    ["a carriage return", "a\r\nb", "a\\r\\nb"],
    ["U+2028", "a b", "a\\u2028b"],
    ["U+2029", "a b", "a\\u2029b"],
    ["a null byte", "a\u0000b", "a\\u0000b"],
    ["an escape character", "a\u001b[31mb", "a\\u001b[31mb"],
  ])("in the message for %s", (_name, message, escaped) => {
    const props = toLogProperties(normalizeError(thrown(message), { diagnostics: "full" }))
    expect(props["errorMessage"]).toBe(escaped)
  })

  it("keeps the line breaks of a stack readable as escapes, in one line", () => {
    const props = toLogProperties(normalizeError(thrown("boom"), { diagnostics: "full" }))
    const stack = String(props["stack"])
    expect(stack).not.toMatch(/[\n\r\u2028\u2029]/)
    expect(stack).toContain("\\n    at x")
  })

  it("leaves no raw break in any string it returns", () => {
    const props = toLogProperties(normalizeError(thrown("x\ny\u2028z"), { diagnostics: "full" }))
    for (const value of Object.values(props))
      if (typeof value === "string") expect(value).not.toMatch(/[\n\r\u2028\u2029]/)
  })
})

describe("injection into public text", () => {
  const Page = defineError({
    namespace: "INJ",
    code: "PAGE",
    category: "runtime",
    publicMessage: "Hello {name}.",
    developerMessage: "Hello {name}.",
    parameters: { name: { type: "text", reason: "test" } },
    troubleshooting: null,
  })

  it("fills a placeholder once and never reads the filled value again", () => {
    const [, error] = fail(Page, { parameters: { name: "{name}{{x}}{$name}" } })
    expect(error.public.message).toBe("Hello {name}{{x}}{$name}.")
  })

  it("carries markup, quotes and line breaks as data, in valid JSON with no raw break", () => {
    const [, error] = fail(Page, { parameters: { name: '</script><b>"x"\\\r\nINFO forged' } })
    for (const text of [
      JSON.stringify(toHttpResponse(error, { status: 400 })),
      JSON.stringify(toProblemDetails(error, { status: 400 })),
    ]) {
      expect(() => JSON.parse(text)).not.toThrow()
      expect(text).not.toMatch(/[\n\r\u2028\u2029]/)
    }
    expect(error.public.message).not.toMatch(/[\n\r]/)
  })
})
