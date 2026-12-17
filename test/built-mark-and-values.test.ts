import { describe, expect, it } from "vitest"
import { createRedactionPolicy, defineError, fail, normalizeError } from "../src/index.js"
import { toClientError } from "../src/client/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"

describe("an error read from an HTTP response is still a built error", () => {
  it("publishes its own code, not CORE.UNKNOWN", () => {
    const error = normalizeHttpResponse(
      { status: 429, headers: {}, body: { error: { type: "rate_limit_error", doc_url: "x" } } },
      { parsers: [createStripeErrorParser()] },
    )
    expect(error.identity.code).not.toBe("CORE.UNKNOWN")
    expect(toClientError(error).code).toBe(error.identity.code)
  })
})

describe("an app's known secret is not kept as a thrown type name", () => {
  const redaction = createRedactionPolicy({ values: ["Zq9fKmWxPvLnBcRt"] })
  const thrown = Object.assign(new Error("x"), { name: "Zq9fKmWxPvLnBcRt" })
  it("through normalizeError", () => {
    expect(normalizeError(thrown, { redaction }).diagnostics?.thrownType).toBe("Error")
  })
  it("through fail", () => {
    const made = defineError({
      namespace: "APP",
      code: "THING",
      category: "unknown",
      publicMessage: "m",
      troubleshooting: null,
    })
    const [, error] = fail(made, { cause: thrown }, { redaction })
    expect(JSON.stringify(error)).not.toContain("Zq9fKmWxPvLnBcRt")
  })
})
