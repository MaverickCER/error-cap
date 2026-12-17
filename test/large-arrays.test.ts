import { describe, expect, it } from "vitest"
import { normalizeError } from "../src/index.js"

function timed(run: () => unknown): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

const SIZES = [1_000_000, 5_000_000] as const

describe("a huge array is cut before it is walked", () => {
  it.each(SIZES)("a top-level array of %i elements finishes fast and records the cut", (size) => {
    const array = new Array<number>(size).fill(1)
    let error = normalizeError(array)
    const ms = timed(() => {
      error = normalizeError(array)
    })
    expect(ms).toBeLessThan(500)
    expect(error.identity.code).toBe("CORE.UNKNOWN")
    expect(error.truncated?.some((t) => t.kind === "property-limit")).toBe(true)
  })

  it.each(SIZES)("an array of %i elements in cause finishes fast and records the cut", (size) => {
    const array = new Array<number>(size).fill(1)
    const error = new Error("outer", { cause: array })
    normalizeError(error)
    let result = normalizeError(error)
    const ms = timed(() => {
      result = normalizeError(error)
    })
    expect(ms).toBeLessThan(500)
    expect(result.causes.length).toBe(1)
    expect(result.causes[0]?.truncated?.some((t) => t.kind === "property-limit")).toBe(true)
  })

  it("cost does not grow with the array length", () => {
    const small = new Array<number>(100_000).fill(1)
    const large = new Array<number>(5_000_000).fill(1)
    normalizeError(small)
    const a = Math.max(
      timed(() => normalizeError(small)),
      1,
    )
    const b = timed(() => normalizeError(large))
    expect(b).toBeLessThan(a * 8 + 50)
  })

  it("a small array is still read", () => {
    expect(normalizeError([1, 2, 3]).identity.code).toBe("CORE.UNKNOWN")
  })
})
