import { createNormalizer } from "./full.js"
import { describe, expect, it, vi } from "vitest"
import {
  defineError,
  deserializeError,
  fail,
  isBuiltError,
  isNormalizedError,
  stringifyError,
  toClientError,
  toLogProperties,
  tryCatch,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import type { NormalizedError } from "../src/index.js"

const Charge = defineError({
  namespace: "BILL",
  code: "CHARGE_FAILED",
  category: "payment",
  publicMessage: "The charge of {amount} failed for {account}.",
  troubleshooting: null,
  parameters: {
    amount: { type: "text", reason: "test" },
    account: { type: "text", reason: "test" },
  },
  retry: { retryable: false },
})

const Plain = defineError({
  namespace: "BILL",
  code: "PLAIN",
  category: "payment",
  publicMessage: "Not done.",
  troubleshooting: null,
  retry: { retryable: false },
})

/** The three mappers, each reduced to the text a reader would receive. */
const mappers: readonly (readonly [string, (e: NormalizedError) => string])[] = [
  ["toClientError", (e) => JSON.stringify(toClientError(e))],
  ["toProblemDetails", (e) => JSON.stringify(toProblemDetails(e, { status: 500 }))],
  ["toHttpResponse", (e) => JSON.stringify(toHttpResponse(e, { status: 500 }).body)],
]

describe("details and parameters come only from create or a parser", () => {
  it("a foreign value with a registered code publishes no details or parameters", () => {
    const normalizer = createNormalizer({ definitions: [Charge] })
    const foreign = normalizer.normalize({
      code: "BILL.CHARGE_FAILED",
      parameters: { amount: "FOREIGN-AMOUNT", account: "FOREIGN-ACCOUNT" },
      details: { note: "FOREIGN-NOTE" },
    })
    expect(foreign.identity.code).toBe("BILL.CHARGE_FAILED")
    expect(foreign.public.parameters).toBeUndefined()
    expect(foreign.public).not.toHaveProperty("details")
    for (const [, show] of mappers) {
      const text = show(foreign)
      expect(text).not.toContain("FOREIGN")
    }
    const created = normalizer.normalize(
      Charge.create({ parameters: { amount: "5", account: "A1" }, details: { note: "OWN-NOTE" } }),
    )
    expect(created.public.parameters).toEqual({ amount: "5", account: "A1" })
    expect(created.public).not.toHaveProperty("details")
    expect(created.diagnostics?.metadata?.["note"]).toBe("OWN-NOTE")
  })
})

describe("an error not built by the library is published as CORE.UNKNOWN by all three mappers", () => {
  it("a hand-built upstream body publishes nothing", () => {
    const [, built] = fail(Charge, { parameters: { amount: "5", account: "A1" } })
    expect(isBuiltError(built)).toBe(true)
    const parsed = JSON.parse(JSON.stringify(built)) as NormalizedError
    const upstream = { ...parsed, public: { ...parsed.public, message: "UPSTREAM-TEXT" } }
    for (const [name, show] of mappers) {
      expect(show(built), name).toContain("BILL.CHARGE_FAILED")
      const text = show(upstream)
      expect(text, name).toContain("CORE.UNKNOWN")
      expect(text, name).not.toContain("UPSTREAM-TEXT")
      expect(text, name).not.toContain("BILL.CHARGE_FAILED")
    }
  })
})

describe("isNormalizedError true does not mean publishable", () => {
  it("shape is not trust", () => {
    const [, built] = fail(Plain)
    const copy = { ...built } as NormalizedError
    expect(isNormalizedError(copy)).toBe(true)
    expect(isBuiltError(copy)).toBe(false)
    const read = deserializeError(stringifyError(built))
    if (!read.ok) throw new Error("the payload should be readable")
    expect(isNormalizedError(read.error)).toBe(true)
    expect(isBuiltError(read.error)).toBe(false)
    expect(toClientError(read.error).code).toBe("CORE.UNKNOWN")
    expect(toClientError(built).code).toBe("BILL.PLAIN")
  })
})

describe("the built mark is absent after JSON, clone or spread, and present across two copies", () => {
  it("built mark", async () => {
    const [, built] = fail(Plain)
    expect(isBuiltError(built)).toBe(true)
    expect(Object.keys(built)).not.toContain(String(Symbol.for("error-cap.built")))
    expect(isBuiltError(JSON.parse(JSON.stringify(built)))).toBe(false)
    expect(isBuiltError(structuredClone(JSON.parse(JSON.stringify(built))))).toBe(false)
    expect(isBuiltError({ ...built })).toBe(false)
    expect(isBuiltError(Object.assign({}, built))).toBe(false)
    vi.resetModules()
    const second = await import("../src/index.js")
    expect(second.isBuiltError).not.toBe(isBuiltError)
    expect(second.isBuiltError(built)).toBe(true)
    expect(second.toClientError(built).code).toBe("BILL.PLAIN")
    const [, fromSecond] = second.fail(Plain)
    expect(isBuiltError(fromSecond)).toBe(true)
  })
})

describe("a shapeless secret under a sensitive name reaches no filled developer template", () => {
  it("developer templates are filled from redacted records", () => {
    const secret = "plainwordsecret"
    const [, error] = fail(Charge, { parameters: { amount: "5", account: "A1" } })
    expect(error.public.message).toBe("The charge of 5 failed for A1.")
    const Keyed = defineError({
      namespace: "BILL",
      code: "KEYED",
      category: "payment",
      publicMessage: "Rejected.",
      developerMessage: "Rejected {password}.",
      developerFix: "Replace {apiKey}.",
      troubleshooting: null,
      retry: { retryable: false },
    })
    const [, keyed] = fail(Keyed, { parameters: { password: secret, apiKey: `${secret}2` } })
    expect(keyed.diagnostics?.message).toBe("Rejected [REDACTED].")
    expect(JSON.stringify(keyed)).not.toContain(secret)
    for (const [name, show] of mappers) expect(show(keyed), name).not.toContain(secret)
  })
})

describe("toLogProperties carries metadata, causes and problems, and redacts an unbuilt error", () => {
  it("log properties", () => {
    const cause = Object.assign(new Error("inner text"), { code: "E_INNER" })
    const [, child] = fail(Plain)
    const [, built] = fail(Charge, {
      parameters: { amount: "5", account: "A1" },
      metadata: { step: "capture" },
      cause,
      aggregate: [child],
    })
    const props = toLogProperties(built)
    expect(props["errorCode"]).toBe("BILL.CHARGE_FAILED")
    expect(props["metadata"]).toEqual({ step: "capture" })
    expect(JSON.stringify(props["causes"])).toContain("E_INNER")
    expect(JSON.stringify(props["problems"])).toContain("BILL.PLAIN")
    const unbuilt = JSON.parse(JSON.stringify(built)) as NormalizedError
    const planted = "planted-token-ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"
    const hand = {
      ...unbuilt,
      diagnostics: { message: `leak ${planted}`, metadata: { password: "hunter2-secret" } },
    } as NormalizedError
    const text = JSON.stringify(toLogProperties(hand))
    expect(text).not.toContain(planted)
    expect(text).not.toContain("hunter2-secret")
  })
})

describe("tryCatch keeps no thrown message by default", () => {
  it("authored by default", async () => {
    const [, error] = await tryCatch(() => {
      throw Object.assign(new TypeError("THROWN-MESSAGE jane@example.com"), { code: "E_PAY" })
    })
    const text = JSON.stringify(error)
    expect(text).not.toContain("THROWN-MESSAGE")
    expect(text).not.toContain("jane@example.com")
    expect(error?.diagnostics?.stack).not.toContain("THROWN-MESSAGE")
    expect(error?.diagnostics?.message).toBeUndefined()
    expect(error?.diagnostics?.thrownType).toBe("TypeError")
    expect(error?.diagnostics?.origin?.file).toContain("claims-core")
    const [, full] = await tryCatch(
      () => {
        throw new TypeError("THROWN-MESSAGE")
      },
      { diagnostics: "full" },
    )
    expect(full?.diagnostics?.message).toContain("THROWN-MESSAGE")
  })
})
