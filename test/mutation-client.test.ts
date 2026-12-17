import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import {
  createRedactionPolicy,
  defineError,
  normalizeError,
  toClientError,
  toLogProperties,
  type NormalizedError,
} from "../src/index.js"

const Parent = defineError({
  namespace: "MUTC",
  code: "PARENT",
  category: "validation",
  publicMessage: "Parent.",
  troubleshooting: null,
})
const Field = defineError({
  namespace: "MUTC",
  code: "FIELD",
  category: "validation",
  publicMessage: "Field.",
  troubleshooting: null,
  developerMessage: "Field developer text.",
})

const field = (metadata: Record<string, unknown>): NormalizedError =>
  buildError(Field, { metadata })

describe("toLogProperties relations", () => {
  it("lists the problems with a text path, a joined path, or none", () => {
    const error = buildError(Parent, {
      aggregate: [
        field({ path: "a.b" }),
        field({ path: ["a", 0, "b"] }),
        field({ path: ["a", true] }),
        field({ path: 5 }),
        field({}),
      ],
    })
    const problems = toLogProperties(error)["problems"] as Record<string, unknown>[]
    expect(problems.map((p) => p["path"])).toEqual([
      "a.b",
      "a.0.b",
      undefined,
      undefined,
      undefined,
    ])
    expect(problems[2]).not.toHaveProperty("path")
    expect(problems[0]).toMatchObject({ code: "MUTC.FIELD", message: "Field developer text." })
    expect(toLogProperties(error)["aggregateCount"]).toBe(5)
  })

  it("uses the public message when the child has no diagnostics, and carries thrownType and originalCode", () => {
    const plain = buildError(Field, {}, { diagnostics: "off" })
    const thrown = buildError(Field, {}, { thrown: new TypeError("x"), originalCode: "OTHER.CODE" })
    const error = buildError(Parent, { aggregate: [plain, thrown] })
    const [first, second] = toLogProperties(error)["problems"] as Record<string, unknown>[]
    expect(first).toEqual({ code: "MUTC.FIELD", message: "Field." })
    expect(second).toMatchObject({ thrownType: "TypeError", originalCode: "OTHER.CODE" })
  })

  it("lists causes only when there are some, and bounds both lists at 50", () => {
    expect(toLogProperties(buildError(Parent))).not.toHaveProperty("causes")
    expect(toLogProperties(buildError(Parent))).not.toHaveProperty("problems")
    const many = Array.from({ length: 60 }, () => buildError(Field))
    const withProblems = toLogProperties(buildError(Parent, { aggregate: many }))
    expect((withProblems["problems"] as unknown[]).length).toBe(50)
    expect(withProblems["aggregateCount"]).toBe(50)
    const withCauses = toLogProperties(buildError(Parent, { cause: new Error("c") }))
    expect(withCauses["causeCount"]).toBe(1)
    expect(withCauses["causes"]).toEqual([
      { code: "CORE.UNKNOWN", message: expect.any(String), thrownType: "Error" },
    ])
  })
})

describe("toLogProperties diagnostics fields", () => {
  it("includes only the diagnostics fields that are held, and leaves them out with diagnostics off", () => {
    const off = toLogProperties(buildError(Field, {}, { diagnostics: "off" }))
    for (const key of [
      "errorMessage",
      "stack",
      "thrownType",
      "fix",
      "docs",
      "provider",
      "originalCode",
      "metadata",
      "origin",
      "snippet",
    ])
      expect(off).not.toHaveProperty(key)
    const on = toLogProperties(buildError(Field, { metadata: { k: "v" } }))
    expect(on["errorMessage"]).toBe("Field developer text.")
    expect(on["metadata"]).toEqual({ k: "v" })
    expect(on).not.toHaveProperty("fix")
  })
})

describe("toLogProperties for an error the library did not build", () => {
  it("reads it again with its diagnostics, redacted by the policy", () => {
    const built = buildError(Field, { metadata: { token: "secret-value" } })
    const copy = JSON.parse(JSON.stringify(built)) as NormalizedError
    const redaction = createRedactionPolicy({ patterns: [/secret-value/] })
    const out = toLogProperties(copy, { redaction })
    expect(out["errorCode"]).toBe("MUTC.FIELD")
    expect(JSON.stringify(out)).not.toContain("secret-value")
    expect(out["errorMessage"]).toBe("Field developer text.")
    expect(out["metadata"]).toBeDefined()
  })

  it("gives CORE.UNKNOWN without diagnostics when the value cannot be read", () => {
    const out = toLogProperties({ nope: true } as unknown as NormalizedError)
    expect(out["errorCode"]).toBe("CORE.UNKNOWN")
    expect(out).not.toHaveProperty("errorMessage")
    expect(out).not.toHaveProperty("stack")
  })
})

describe("toClientError for an unbuilt error", () => {
  it("publishes CORE.UNKNOWN with the default text, never the given fields", () => {
    const client = toClientError(JSON.parse(JSON.stringify(buildError(Field))) as NormalizedError)
    expect(client.code).toBe("CORE.UNKNOWN")
    expect(client.message).toBe(normalizeError(new Error("x")).public.message)
    expect(client).not.toHaveProperty("fields")
  })

  it("leaves fields out when the error has none, and keeps them when it has some", () => {
    expect(toClientError(buildError(Parent))).not.toHaveProperty("fields")
    const withFields = toClientError(
      buildError(Parent, { fields: [{ path: ["a", 0], code: "required" }] }),
    )
    expect(withFields.fields).toEqual([
      { path: ["a", 0], code: "required", messageId: "validation.required" },
    ])
    expect(toClientError(buildError(Parent, { fields: [] }))).not.toHaveProperty("fields")
  })
})
