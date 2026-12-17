import { describe, expect, it } from "vitest"
import { createCancellationParser, createNormalizer, normalizeError } from "../src/index.js"
import { createFetchErrorParser } from "../src/fetch/index.js"

const fetchNormalizer = createNormalizer({ parsers: [createFetchErrorParser()] })

describe("abort and timeout shapes map to the core codes by default", () => {
  it("a DOMException abort", () => {
    expect(normalizeError(new DOMException("x", "AbortError")).identity.code).toBe("CORE.CANCELLED")
  })

  it("a DOMException timeout", () => {
    expect(normalizeError(new DOMException("x", "TimeoutError")).identity.code).toBe("CORE.TIMEOUT")
  })

  it("the reason of an aborted signal", () => {
    const controller = new AbortController()
    controller.abort()
    expect(normalizeError(controller.signal.reason).identity.code).toBe("CORE.CANCELLED")
  })

  it("the reason of AbortSignal.timeout", async () => {
    const signal = AbortSignal.timeout(5)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(normalizeError(signal.reason).identity.code).toBe("CORE.TIMEOUT")
  })

  it("an object with an own name AbortError or TimeoutError maps through the fetch parser only", () => {
    expect(normalizeError({ name: "AbortError" }).identity.code).toBe("CORE.UNKNOWN")
    expect(fetchNormalizer.normalize({ name: "AbortError" }).identity.code).toBe("CORE.CANCELLED")
    expect(fetchNormalizer.normalize({ name: "TimeoutError" }).identity.code).toBe("CORE.TIMEOUT")
  })

  it("the fetch parser maps the same shapes", () => {
    expect(fetchNormalizer.normalize(new DOMException("x", "AbortError")).identity.code).toBe(
      "CORE.CANCELLED",
    )
    expect(fetchNormalizer.normalize(new DOMException("x", "TimeoutError")).identity.code).toBe(
      "CORE.TIMEOUT",
    )
    const wrapped = new TypeError("fetch failed", { cause: new DOMException("x", "AbortError") })
    expect(fetchNormalizer.normalize(wrapped).identity.code).toBe("CORE.CANCELLED")
  })

  it("a forged accessor-name object is not read as a cancellation", () => {
    let ran = false
    const forged = {
      get name() {
        ran = true
        return "AbortError"
      },
    }
    expect(normalizeError(forged).identity.code).toBe("CORE.UNKNOWN")
    expect(ran).toBe(false)
  })
})

describe("createCancellationParser refuses a missing option with a clear error", () => {
  it("names the problem for no argument", () => {
    // @ts-expect-error the argument is required
    expect(() => createCancellationParser()).toThrow(/createCancellationParser/)
    // @ts-expect-error the argument is required
    expect(() => createCancellationParser()).not.toThrow(/Cannot read properties/)
  })

  it("names the problem for a missing check", () => {
    // @ts-expect-error isCancellation is required
    expect(() => createCancellationParser({ id: "x" })).toThrow(/isCancellation/)
  })
})

describe("an invalid address has its own network code", () => {
  it("maps ERR_INVALID_URL on the error or its cause", () => {
    const direct = Object.assign(new TypeError("Invalid URL"), { code: "ERR_INVALID_URL" })
    const wrapped = new TypeError("fetch failed", { cause: direct })
    expect(fetchNormalizer.normalize(direct).identity.code).toBe("NETWORK.INVALID_URL")
    expect(fetchNormalizer.normalize(wrapped).identity.code).toBe("NETWORK.INVALID_URL")
  })
})
