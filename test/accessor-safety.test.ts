import { describe, expect, it } from "vitest"
import { isNormalizedError, normalizeError } from "../src/index.js"

const KEYS = [
  "message",
  "name",
  "code",
  "stack",
  "cause",
  "errors",
  "status",
  "type",
  "identity",
  "public",
  "causes",
  "schemaVersion",
  "parameters",
  "details",
  "metadata",
  "retry",
  "toJSON",
  "constructor",
] as const

function trap(hits: Set<string>, key: string): PropertyDescriptor {
  return {
    get() {
      hits.add(key)
      return key === "cause" ? undefined : "value"
    },
    enumerable: true,
    configurable: true,
  }
}

/** Stands in for a getter that never returns: it spins for a bounded time and records that it ran. */
function spin(state: { ran: boolean }): never {
  state.ran = true
  const end = Date.now() + 1500
  while (Date.now() < end) {
    // busy wait
  }
  throw new Error("getter ran")
}

describe("reading never runs an accessor", () => {
  it.each(KEYS)("an own %s accessor on an Error is not run", (key) => {
    const hits = new Set<string>()
    const error = new Error("o")
    Object.defineProperty(error, key, trap(hits, key))
    normalizeError(error, { diagnostics: "full" })
    expect([...hits]).toEqual([])
  })

  it.each(KEYS)("an own %s accessor on a plain object is not run", (key) => {
    const hits = new Set<string>()
    const object = {}
    Object.defineProperty(object, key, trap(hits, key))
    normalizeError(object, { diagnostics: "full" })
    expect([...hits]).toEqual([])
  })

  it.each(["message", "name", "stack"] as const)(
    "a %s accessor on a subclass prototype is not run",
    (key) => {
      const hits = new Set<string>()
      class Custom extends Error {}
      Object.defineProperty(Custom.prototype, key, trap(hits, key))
      normalizeError(new Custom("x"), { diagnostics: "full" })
      expect([...hits]).toEqual([])
    },
  )

  it("a getter that would never return is not run", () => {
    const state = { ran: false }
    class Hang extends Error {
      override get name(): string {
        return spin(state)
      }
      override get message(): string {
        return spin(state)
      }
    }
    const own = new Error("x")
    Object.defineProperty(own, "message", { get: () => spin(state) })
    expect(normalizeError(new Hang("x")).identity.code).toBe("CORE.UNKNOWN")
    expect(normalizeError(own).identity.code).toBe("CORE.UNKNOWN")
    expect(state.ran).toBe(false)
  })

  it("isNormalizedError runs no getter on identity, public or causes", () => {
    const hits = new Set<string>()
    const object = {}
    for (const key of ["identity", "public", "causes"])
      Object.defineProperty(object, key, trap(hits, key))
    expect(isNormalizedError(object)).toBe(false)
    expect([...hits]).toEqual([])
  })

  it("isNormalizedError does not run a getter that would never return", () => {
    const state = { ran: false }
    const object = {}
    Object.defineProperty(object, "identity", { get: () => spin(state) })
    expect(isNormalizedError(object)).toBe(false)
    expect(state.ran).toBe(false)
  })

  it("isNormalizedError still accepts a plain data shape", () => {
    const built = normalizeError(new Error("x"))
    expect(isNormalizedError(built)).toBe(true)
    expect(isNormalizedError({ ...built })).toBe(true)
  })
})
