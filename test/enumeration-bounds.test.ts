import { describe, expect, it } from "vitest"
import { normalizeError } from "../src/index.js"
import { growth } from "./timing-support.js"

function timed(run: () => unknown): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

/** Best of a few runs, which removes one-off scheduler pauses. */
function best(run: () => unknown, runs = 3): number {
  let low = Infinity
  for (let i = 0; i < runs; i++) low = Math.min(low, timed(run))
  return low
}

describe("enumeration work is bounded", () => {
  it.each([1e5, 1e6, 1e7])(
    "a Uint8Array of %i elements is cut before its keys are listed",
    (size) => {
      const bytes = new Uint8Array(size)
      let result = normalizeError(bytes)
      const ms = best(() => {
        result = normalizeError(bytes)
      })
      expect(ms).toBeLessThan(300)
      expect(result.identity.code).toBe("CORE.UNKNOWN")
      expect(result.truncated?.some((t) => t.kind === "property-limit")).toBe(true)
    },
  )

  it("a typed array inside cause is cut the same way", () => {
    const error = new Error("outer", { cause: new Float64Array(5e6) })
    normalizeError(error)
    expect(best(() => normalizeError(error))).toBeLessThan(300)
  })

  it("a Map and a Set with a million entries cost no more than a small object", () => {
    const map = new Map<number, number>()
    const set = new Set<number>()
    for (let i = 0; i < 1e6; i++) {
      map.set(i, i)
      set.add(i)
    }
    expect(best(() => normalizeError(map))).toBeLessThan(300)
    expect(best(() => normalizeError(set))).toBeLessThan(300)
  })

  it("an object with a million keys stays within a generous bound and records the cut", () => {
    const wide: Record<string, number> = {}
    for (let i = 0; i < 1e6; i++) wide["k" + i] = i
    let result = normalizeError(wide)
    const ms = best(() => {
      result = normalizeError(wide)
    }, 2)
    expect(ms).toBeLessThan(5000)
    expect(result.truncated?.some((t) => t.kind === "property-limit")).toBe(true)
  })

  it("an Error with a million own properties stays within a generous bound", () => {
    const error = new Error("wide")
    for (let i = 0; i < 1e6; i++) (error as unknown as Record<string, number>)["p" + i] = i
    expect(best(() => normalizeError(error), 2)).toBeLessThan(5000)
  })

  it("growth is linear or better between 1e5 and 1e6 own keys", () => {
    const make = (n: number): Record<string, number> => {
      const o: Record<string, number> = {}
      for (let i = 0; i < n; i++) o["k" + i] = i
      return o
    }
    const small = make(1e5)
    const large = make(1e6)
    // Ten times the keys may cost about ten times as much; a quadratic walk would cost ten times that again.
    expect(
      growth(
        () => void normalizeError(small),
        () => void normalizeError(large),
        10,
        3,
      ),
    ).toBeLessThan(5)
  })
})
