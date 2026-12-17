import { describe, expect, it, vi } from "vitest"
import { defineError, isErrorDefinition, type ErrorDefinition } from "../src/definitions/index.js"

// Imported again inside a test, so module-level constants are built while that test runs.
const freshDefinitions = () => {
  vi.resetModules()
  return import("../src/definitions/index.js")
}

const input = {
  namespace: "MUTD",
  code: "ONE",
  category: "unknown",
  publicMessage: "One.",
  troubleshooting: null,
} as const

const withParameters = (parameters: unknown): ErrorDefinition =>
  defineError({ ...input, parameters: parameters as never })
const specOf = (spec: unknown): unknown => withParameters({ p: spec }).parameters["p"]
const badSpec = (spec: unknown): void => {
  expect(() => specOf(spec)).toThrow(
    new TypeError(
      'Invalid spec for parameter "p". Use boolean, integer, number, date, enum with values, or text with a reason.',
    ),
  )
}

describe("isErrorDefinition", () => {
  const real = defineError(input)
  const marked = <T extends object>(target: T, over: object = {}): T => {
    Object.assign(target, real, { create: real.create }, over)
    Object.defineProperty(target, Symbol.for("error-cap.definition"), { value: true })
    return target
  }

  it("needs an object with a parameters object", () => {
    expect(isErrorDefinition(marked({}))).toBe(true)
    expect(isErrorDefinition(marked(() => undefined))).toBe(false)
    expect(isErrorDefinition(marked({}, { parameters: null }))).toBe(false)
    expect(isErrorDefinition(null)).toBe(false)
  })
})

describe("parameter specs", () => {
  it("copies each kind exactly, adding no absent bound", () => {
    expect(specOf({ type: "boolean", extra: 1 })).toStrictEqual({ type: "boolean" })
    expect(specOf({ type: "date" })).toStrictEqual({ type: "date" })
    expect(specOf({ type: "number" })).toStrictEqual({ type: "number" })
    expect(specOf({ type: "integer", min: 1 })).toStrictEqual({ type: "integer", min: 1 })
    expect(specOf({ type: "integer", max: 1 })).toStrictEqual({ type: "integer", max: 1 })
    expect(specOf({ type: "integer", min: 2, max: 2 })).toStrictEqual({
      type: "integer",
      min: 2,
      max: 2,
    })
    expect(specOf({ type: "integer", min: 1, max: 2 })).toStrictEqual({
      type: "integer",
      min: 1,
      max: 2,
    })
    badSpec({ type: "integer", min: 3, max: 2 })
  })

  it("bounds enum values", () => {
    const values = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`)
    expect(specOf({ type: "enum", values: values(100) })).toStrictEqual({
      type: "enum",
      values: values(100),
    })
    badSpec({ type: "enum", values: values(101) })
    badSpec({ type: "enum", values: [] })
    badSpec({ type: "enum", values: ["a", ""] })
    badSpec({ type: "enum", values: ["a", 5] })
    badSpec({ type: "enum", values: [["a"]] })
    const long = "x".repeat(2000)
    expect(specOf({ type: "enum", values: [long] })).toStrictEqual({ type: "enum", values: [long] })
    badSpec({ type: "enum", values: [`${long}x`] })
  })

  it("bounds text reason and maxLength", () => {
    const reason = "r".repeat(500)
    expect(specOf({ type: "text", reason })).toStrictEqual({ type: "text", reason })
    for (const bad of [`${reason}r`, "", 5, ["a"], undefined])
      badSpec({ type: "text", reason: bad })
    badSpec({ type: "bogus", reason: "why" })
    for (const maxLength of [1, 2000])
      expect(specOf({ type: "text", reason: "why", maxLength })).toStrictEqual({
        type: "text",
        reason: "why",
        maxLength,
      })
    for (const maxLength of [0, 2001, 1.5, "5"]) badSpec({ type: "text", reason: "why", maxLength })
  })

  it("needs a plain object of parameters", () => {
    const message = new TypeError(
      'parameters must be an object like { count: { type: "integer" } }.',
    )
    for (const bad of [5, "", [], () => undefined])
      expect(() => withParameters(bad)).toThrow(message)
  })

  it.each(["constructor", "prototype"])("refuses the name %s", async (name) => {
    const fresh = await freshDefinitions()
    const parameters = { [name]: { type: "boolean" as const } }
    expect(() => fresh.defineError({ ...input, parameters })).toThrow(
      new TypeError(`Invalid parameter name "${name}".`),
    )
  })
})

describe("defineError output", () => {
  it("leaves absent documentation fields absent", () => {
    const made = defineError(input)
    for (const name of ["developerMessage", "title", "summary", "since", "httpStatus"])
      expect(Object.hasOwn(made, name)).toBe(false)
  })

  it("keeps the troubleshooting a maintainer error gives", () => {
    const made = defineError({
      ...input,
      audience: "maintainer",
      troubleshooting: { text: "Wait.", action: "retry" },
    })
    expect(made.troubleshooting).toStrictEqual({
      id: "mutd.one.troubleshooting",
      text: "Wait.",
      action: "retry",
    })
  })

  it("sets cause like the cause option", () => {
    const cause = new Error("inner")
    expect(
      Object.getOwnPropertyDescriptor(defineError(input).create({ cause }), "cause"),
    ).toStrictEqual({ value: cause, writable: true, configurable: true, enumerable: false })
  })

  it("puts a user error's fields on the error", () => {
    const fields = [{ path: "a", code: "c" }] as never
    const made = defineError(input).create({ fields }) as unknown as Record<string, unknown>
    expect(made["fields"]).toBe(fields)
    expect(made["metadata"]).toBeUndefined()
  })

  it("moves a maintainer error's values to metadata, with no empty fields entry", () => {
    const hidden = defineError({ ...input, audience: "maintainer" })
    const fields = [{ path: "a", code: "c" }] as never
    const bare = hidden.create({ details: { d: 1 } }) as unknown as Record<string, unknown>
    expect(bare["metadata"]).toStrictEqual({ d: 1 })
    const full = hidden.create({ fields }) as unknown as Record<string, unknown>
    expect(full["metadata"]).toStrictEqual({ fields })
    expect(full["fields"]).toBeUndefined()
  })
})

describe("the CORE definitions' published text", () => {
  it("is exact", async () => {
    const { coreErrors, ERROR_DOCS_BASE } = await freshDefinitions()
    expect(ERROR_DOCS_BASE).toBe("https://maverickcer.github.io/error-cap/errors")
    for (const d of Object.values(coreErrors))
      expect(d.docs).toBe(`https://maverickcer.github.io/error-cap/errors/${d.identity.code}`)
    expect(
      Object.fromEntries(Object.entries(coreErrors).map(([k, d]) => [k, d.developerFix])),
    ).toStrictEqual({
      INVALID_INPUT: "Read diagnostics.metadata.parameter and expected, then fix the call.",
      UNSUPPORTED_RUNTIME:
        "Run on a runtime that has the feature named in diagnostics.metadata.feature, or leave out the option that needs it.",
      UNKNOWN:
        "Read diagnostics.thrownType and originalCode, then register a definition or a parser for this failure so it gets its own code.",
      CANCELLED:
        "Nothing to fix when the caller aborted on purpose. Otherwise find which signal fired and why.",
      TIMEOUT: "Raise timeoutMs when the work is slow on purpose, or find what the work waits on.",
      DESERIALIZATION_FAILED:
        "Check that the payload came from serializeError and was not cut or changed on the way. diagnostics.message names the first problem.",
      UNSUPPORTED_SCHEMA:
        "Upgrade the reader of this payload: the sender writes a newer schema version than READABLE_SCHEMA_VERSIONS lists.",
      INTERNAL_DEFECT:
        "Report the code and cause to the package's maintainers; nothing in the call can fix it.",
      CALLBACK_FAILED:
        "A handler passed to match threw. Fix the handler; the type of what it threw is on the cause.",
    })
  })
})
