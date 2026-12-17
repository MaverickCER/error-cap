import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"

/** An object whose every conversion records that user code ran. */
function trap(log: string[], label: string): object {
  return {
    [Symbol.toPrimitive]() {
      log.push(`${label}:toPrimitive`)
      return "x"
    },
    toString() {
      log.push(`${label}:toString`)
      return "x"
    },
    valueOf() {
      log.push(`${label}:valueOf`)
      return "x"
    },
  }
}

describe("object-valued data properties run no code while reading", () => {
  it.each(["message", "name"] as const)(
    "an Error with an object-valued own %s runs nothing",
    (key) => {
      const log: string[] = []
      const error = new Error("boom")
      Object.defineProperty(error, key, {
        value: trap(log, key),
        configurable: true,
        writable: true,
      })
      normalizeError(error)
      expect(log).toStrictEqual([])
    },
  )

  it.each(["message", "name"] as const)(
    "a subclass with an object-valued prototype %s runs nothing",
    (key) => {
      const log: string[] = []
      class Custom extends Error {}
      Object.defineProperty(Custom.prototype, key, { value: trap(log, key), configurable: true })
      normalizeError(new Custom("boom"))
      expect(log).toStrictEqual([])
    },
  )

  it("a plain object with object-valued fields runs nothing", () => {
    const log: string[] = []
    normalizeError({
      message: trap(log, "m"),
      name: trap(log, "n"),
      code: trap(log, "c"),
      stack: trap(log, "s"),
    })
    expect(log).toStrictEqual([])
  })

  it("object-valued fields in cause and aggregate children run nothing", () => {
    const log: string[] = []
    const inner = new Error("inner")
    Object.defineProperty(inner, "message", { value: trap(log, "inner"), configurable: true })
    const aggregate = new AggregateError([inner], "outer")
    normalizeError(new Error("top", { cause: inner }))
    normalizeError(aggregate)
    expect(log).toStrictEqual([])
  })

  it("a normalizer with parsers sees the same: nothing runs", () => {
    const log: string[] = []
    const normalizer = createNormalizer({})
    const error = new TypeError("t")
    Object.defineProperty(error, "name", { value: trap(log, "n"), configurable: true })
    normalizer.normalize(error)
    expect(log).toStrictEqual([])
  })

  it("still reads the stack of an Error whose name and message are strings", () => {
    const error = new RangeError("plain")
    const result = normalizeError(error)
    expect(result.diagnostics?.stack ?? "").toContain("RangeError")
  })
})
