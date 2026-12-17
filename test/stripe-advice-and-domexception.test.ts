import { describe, expect, it } from "vitest"
import { createNormalizer, normalizeError } from "../src/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"

const normalizer = createNormalizer({ parsers: [createStripeErrorParser()] })
const decline = (extra: Record<string, unknown>): ReturnType<typeof normalizer.normalize> =>
  normalizer.normalize({
    error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", ...extra },
  })

describe("stripe advice codes are retry hints", () => {
  it("reads try_again_later as retryable", () => {
    const e = decline({ advice_code: "try_again_later" })
    expect(e.retry.retryable).toBe(true)
    expect(e.retry.reason).toBe("provider-advice.try_again_later")
  })

  it.each(["do_not_try_again", "confirm_card_data"])("reads %s as not retryable", (code) => {
    const e = decline({ advice_code: code })
    expect(e.retry.retryable).toBe(false)
    expect(e.retry.reason).toBe(`provider-advice.${code}`)
  })

  it("keeps the definition's retry for an unknown or missing advice code", () => {
    const base = decline({}).retry
    expect(decline({ advice_code: "something_new" }).retry).toStrictEqual(base)
    expect(decline({ advice_code: 7 }).retry).toStrictEqual(base)
  })

  it("records advice_code and network_decline_code in diagnostics only", () => {
    const e = decline({ advice_code: "try_again_later", network_decline_code: "51" })
    const metadata = e.diagnostics?.metadata
    expect(metadata?.["adviceCode"]).toBe("try_again_later")
    expect(metadata?.["networkDeclineCode"]).toBe("51")
    expect(JSON.stringify(e.public)).not.toContain("try_again_later")
  })

  it("does not publish an advice code with an unsafe shape", () => {
    const e = decline({ advice_code: "x\ny sk_live_abcdefgh12345678", network_decline_code: "a b" })
    expect(e.retry.reason ?? "").not.toContain("sk_live")
    expect(e.diagnostics?.metadata?.["adviceCode"]).toBeUndefined()
    expect(e.diagnostics?.metadata?.["networkDeclineCode"]).toBeUndefined()
  })
})

describe("a native DOMException is cancellation or timeout", () => {
  it("maps an abort", () => {
    const e = normalizeError(new DOMException("aborted", "AbortError"))
    expect(e.identity.code).toBe("CORE.CANCELLED")
  })

  it("maps a timeout", () => {
    const e = normalizeError(new DOMException("slow", "TimeoutError"))
    expect(e.identity.code).toBe("CORE.TIMEOUT")
  })

  it("maps the reason of an aborted signal", () => {
    const controller = new AbortController()
    controller.abort()
    expect(normalizeError(controller.signal.reason).identity.code).toBe("CORE.CANCELLED")
    expect(normalizeError(AbortSignal.timeout(1).reason ?? new Error("x")).identity.code).not.toBe(
      "CORE.CANCELLED",
    )
  })

  it("leaves other DOMExceptions unknown", () => {
    expect(normalizeError(new DOMException("x", "NotFoundError")).identity.code).toBe(
      "CORE.UNKNOWN",
    )
  })

  it("runs no getter; only without Error.isError can a proxy getPrototypeOf trap run", () => {
    let ran = false
    // Without `Error.isError` a proxy of an error reads as one, so its prototype trap can run.
    let looked = false
    const forged = {
      get name(): string {
        ran = true
        return "AbortError"
      },
      get code(): number {
        ran = true
        return 20
      },
    }
    expect(normalizeError(forged).identity.code).toBe("CORE.UNKNOWN")
    const proxy = new Proxy(new DOMException("x", "AbortError"), {
      get(): never {
        ran = true
        throw new Error("trap")
      },
      getPrototypeOf(): never {
        looked = true
        throw new Error("trap")
      },
    })
    expect(normalizeError(proxy).identity.code).toBe("CORE.UNKNOWN")
    expect(ran).toBe(false)
    if ("isError" in Error) expect(looked).toBe(false)
  })

  it("is not fooled by an own code of 20 on a plain error", () => {
    const err = Object.assign(new Error("x"), { code: 20 })
    expect(normalizeError(err).identity.code).toBe("CORE.UNKNOWN")
  })
})
