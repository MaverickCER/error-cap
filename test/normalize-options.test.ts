import { describe, expect, it } from "vitest"
import { normalizeError, resolveLimits } from "../src/index.js"

describe("normalizeError never throws on its options", () => {
  it("an unknown limit key falls back to defaults", () => {
    const error = normalizeError(new Error("x"), { limits: { nope: 1 } as never })
    expect(error.identity.code).toBe("CORE.UNKNOWN")
  })

  it("a bad limit value falls back to defaults", () => {
    const error = normalizeError(new Error("x"), { limits: { maxCauseDepth: -3 } })
    expect(error.identity.code).toBe("CORE.UNKNOWN")
  })

  it("an options getter that throws does not propagate", () => {
    const options = {}
    for (const key of ["limits", "diagnostics", "includeStack", "hooks", "definitions", "parsers"])
      Object.defineProperty(options, key, {
        get() {
          throw new Error("boom")
        },
        enumerable: true,
      })
    expect(normalizeError(new Error("x"), options).identity.code).toBe("CORE.UNKNOWN")
  })

  it("null or a non-object as options is ignored", () => {
    expect(normalizeError(new Error("x"), null as never).identity.code).toBe("CORE.UNKNOWN")
    expect(normalizeError(new Error("x"), 5 as never).identity.code).toBe("CORE.UNKNOWN")
  })

  it("resolveLimits itself still throws on a bad key", () => {
    expect(() => resolveLimits({ nope: 1 } as never)).toThrow(TypeError)
  })
})
