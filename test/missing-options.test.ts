import { describe, expect, it } from "vitest"
import { normalizeError } from "../src/index.js"
import { toHttpResponse } from "../src/http/index.js"
import { createDatabaseErrorParser } from "../src/database/index.js"

describe("missing options give a clear error, never a raw TypeError about undefined", () => {
  it("toHttpResponse(error) with no options takes the status from the definition", () => {
    const run = (): { status: number } =>
      (toHttpResponse as (e: unknown) => { status: number })(normalizeError("x"))
    expect(run).not.toThrow()
    expect(run().status).toBe(500)
  })
  it("toHttpResponse(error, {}) without a status", () => {
    const run = (): { status: number } =>
      (toHttpResponse as (e: unknown, o: unknown) => { status: number })(normalizeError("x"), {})
    expect(run().status).toBe(500)
  })
  it("createDatabaseErrorParser() with no options", () => {
    const run = (): unknown => (createDatabaseErrorParser as () => unknown)()
    expect(run).toThrow(/driver/)
    expect(run).not.toThrow(/undefined/)
  })
  it("createDatabaseErrorParser with an unknown driver", () => {
    const run = (): unknown =>
      (createDatabaseErrorParser as (o: unknown) => unknown)({ driver: "oracle" })
    expect(run).toThrow(/driver/)
  })
})
