import { describe, expect, it } from "vitest"
import { ERROR_PARSER_CASES, runCases } from "../src/conformance/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import {
  containsSecret,
  createRedactionPolicy,
  defineError,
  type ErrorParser,
} from "../src/index.js"

const LISTED = defineError({
  namespace: "APP",
  code: "LISTED",
  category: "validation",
  publicMessage: "Check the fields.",
  troubleshooting: null,
})

describe("a parser that uses every reader of its context", () => {
  it("passes the parser cases", async () => {
    const seen: unknown[] = []
    const parser: ErrorParser = {
      contract: 1,
      id: "app.listed",
      priority: 10,
      produces: [LISTED],
      match: (input, context) => {
        const list = context.inspect(input).get("app_list")
        return context.arrayLength(list) === 1
      },
      parse: (input, context) => {
        const list = context.inspect(input).get("app_list")
        const [first] = context.readArray(list) ?? []
        seen.push(first, context.findDefinition("APP.LISTED")?.identity.code)
        return {
          definition: LISTED,
          fields: [{ path: [String(first)], code: "required" }],
        }
      },
    }
    const report = await runCases(ERROR_PARSER_CASES, () => ({
      parser,
      accepts: [{ app_list: ["email"], message: "boom" }],
    }))
    expect(report.failures).toEqual([])
    expect(seen).toContain("email")
    expect(seen).toContain("APP.LISTED")
  })
})

describe("a status text in full diagnostics", () => {
  it("is redacted before it is kept", () => {
    const error = normalizeHttpResponse(
      { status: 500, statusText: "Bearer abcDEF123456ghiJKL789" },
      { diagnostics: "full" },
    )
    const http = JSON.stringify(error.diagnostics?.metadata)
    expect(http).toContain("statusText")
    expect(http).not.toContain("abcDEF123456ghiJKL789")
  })
})

describe("a given secret with characters only strict URL encoding escapes", () => {
  it("is found in that encoding", () => {
    const policy = createRedactionPolicy({ values: ["pa!ss'(word)*"] })
    expect(containsSecret("q=pa%21ss%27%28word%29%2A", policy)).toBe(true)
    expect(containsSecret("q=nothing", policy)).toBe(false)
  })
})

describe("a status text when the caller's redaction rule throws", () => {
  it("is replaced", () => {
    const redaction = createRedactionPolicy({
      shouldRedact: () => {
        throw new Error("rule failed")
      },
    })
    const error = normalizeHttpResponse(
      { status: 500, statusText: '{"note":"keep me out"}' },
      { diagnostics: "full", redaction },
    )
    expect(JSON.stringify(error.diagnostics?.metadata)).not.toContain("keep me out")
  })
})
