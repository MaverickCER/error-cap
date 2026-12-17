import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { createRedactionPolicy, normalizeError } from "../src/index.js"

// A runtime such as Node 22 has no `Error.isError`. Removing it here runs that path on any runtime.
const held = Reflect.getOwnPropertyDescriptor(Error, "isError")
beforeAll(() => {
  Reflect.deleteProperty(Error, "isError")
})
afterAll(() => {
  if (held) Reflect.defineProperty(Error, "isError", held)
})

const engine = (): PropertyDescriptor =>
  Reflect.getOwnPropertyDescriptor(new Error(), "stack") as PropertyDescriptor
const stackOf = (value: unknown) => normalizeError(value).diagnostics

describe("an error where Error.isError is missing", () => {
  it.each([new Error("boom"), new TypeError("boom")])("keeps stack and origin of %s", (error) => {
    const kept = stackOf(error)
    expect(kept?.stack).toContain("native-without-iserror")
    expect(kept?.origin?.file).toContain("native-without-iserror")
  })

  it("never calls a stack accessor of the caller's", () => {
    const get = vi.fn(() => "at fake (/x.js:1:1)")
    const error = new Error("boom")
    Object.defineProperty(error, "stack", { get, configurable: true })
    expect(stackOf(error)?.stack).toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })

  it("gives no stack to a plain object that borrows the engine's getter", () => {
    const plain = Object.defineProperty({ message: "boom" }, "stack", engine())
    expect(stackOf(plain)?.stack).toBeUndefined()
  })

  it("runs no get trap of a proxy", () => {
    const get = vi.fn()
    const reports = new Proxy({}, { get, getOwnPropertyDescriptor: () => engine() })
    for (const proxy of [new Proxy(new Error("boom"), { get }), reports])
      expect(stackOf(proxy)?.stack).toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })

  it("throws nothing for a revoked proxy", () => {
    const { proxy, revoke } = Proxy.revocable(new Error("boom"), {})
    revoke()
    expect(() => stackOf(proxy)).not.toThrow()
  })

  it("does not take a toStringTag for an error", () => {
    const spoof = { [Symbol.toStringTag]: "Error" }
    expect(stackOf(spoof)?.stack).toBeUndefined()
  })

  it("contains a throwing Error.prepareStackTrace", () => {
    const before = Error.prepareStackTrace
    Error.prepareStackTrace = () => {
      throw new Error("formatter")
    }
    try {
      const error = new Error("boom")
      expect(stackOf(error)?.stack).toBeUndefined()
    } finally {
      if (before) Error.prepareStackTrace = before
      else Reflect.deleteProperty(Error, "prepareStackTrace")
    }
  })

  it("redacts the kept stack and leaves the message out of it", () => {
    const redaction = createRedactionPolicy({ values: ["native-without"] })
    const kept = normalizeError(new Error("thrown words"), { redaction }).diagnostics?.stack
    expect(kept).toContain("iserror.test")
    expect(kept).not.toContain("native-without")
    expect(kept).not.toContain("thrown words")
  })
})
