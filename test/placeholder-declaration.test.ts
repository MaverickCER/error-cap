import { describe, expect, it } from "vitest"
import { defineError, defineErrors } from "../src/index.js"

const base = {
  namespace: "PH",
  code: "X",
  category: "validation" as const,
  troubleshooting: null,
}

describe("a public message may name only declared parameters", () => {
  it("refuses an undeclared placeholder with a named RangeError", () => {
    expect(() => defineError({ ...base, publicMessage: "Hello {who}." })).toThrow(RangeError)
    expect(() => defineError({ ...base, publicMessage: "Hello {who}." })).toThrow(/who/)
  })

  it("refuses an undeclared {$name} placeholder", () => {
    expect(() =>
      defineError({
        ...base,
        publicMessage: "Hello {$who}.",
        parameters: { other: { type: "text", reason: "test" } },
      }),
    ).toThrow(/who/)
  })

  it("accepts declared placeholders and escaped braces", () => {
    expect(() =>
      defineError({
        ...base,
        publicMessage: "Hello {who}, {{literal}}.",
        parameters: { who: { type: "text", reason: "test" } },
      }),
    ).not.toThrow()
  })

  it("applies the same rule through defineErrors", () => {
    expect(() =>
      defineErrors({
        namespace: "PH",
        errors: {
          X: { category: "validation", publicMessage: "No {thing}.", troubleshooting: null },
        },
      }),
    ).toThrow(/thing/)
  })
})
