import { describe, expect, it } from "vitest"
import { normalizeError } from "../src/index.js"
import { toHttpResponse, toProblemDetails, toProblemResponse } from "../src/http/index.js"

describe("http responses carry nosniff and fail clearly", () => {
  it("sends x-content-type-options nosniff from toHttpResponse and toProblemResponse", () => {
    const error = normalizeError(new Error("x"))
    expect(toHttpResponse(error, { status: 500 }).headers["x-content-type-options"]).toBe("nosniff")
    const problem = toProblemDetails(error, { status: 500 })
    expect(toProblemResponse(problem).headers["x-content-type-options"]).toBe("nosniff")
  })
  it("toProblemDetails without options takes the status from the definition", () => {
    const error = normalizeError(new Error("x"))
    expect((toProblemDetails as (e: unknown) => { status: number })(error).status).toBe(500)
  })
})
