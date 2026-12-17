import { describe, expect, it } from "vitest"
import {
  defineError,
  defineErrorCatalog,
  isError,
  tryCatch,
  createParserRegistry,
} from "../src/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"

const notFound = defineError({
  namespace: "APP",
  code: "NOT_FOUND",
  category: "not-found",
  publicMessage: "We could not find that.",
  troubleshooting: { text: "Check the address and try again.", action: "fix-input" },
  developerFix: "Create the record first.",
})
const catalog = defineErrorCatalog({ namespace: "APP", errors: { NOT_FOUND: notFound } })

describe("tryCatch", () => {
  it("returns data for sync success and stays synchronous", () => {
    const [data, error] = tryCatch(() => 42)
    expect(data).toBe(42)
    expect(error).toBeUndefined()
  })
  it("returns a normalized, identified error for a sync throw, with typed identification", () => {
    const [data, error] = tryCatch(
      () => {
        throw notFound.create({ cause: new Error("row 7 jane@example.com") })
      },
      { definitions: [catalog], diagnostics: "full" },
    )
    expect(data).toBeUndefined()
    if (error === undefined) throw new Error("expected error")
    expect(error.identity.code).toBe("APP.NOT_FOUND")
    expect(error.public.messageId).toBe("app.not_found")
    expect(error.public.troubleshooting).toEqual({
      id: "app.not_found.troubleshooting",
      action: "fix-input",
    })
    expect(error.diagnostics?.fix).toBe("Create the record first.")
    expect(error.diagnostics?.stack).toBeTruthy()
    expect(JSON.stringify(error)).not.toContain("jane@example.com")
    expect(isError(error, notFound)).toBe(true)
    if (isError(error, notFound)) {
      const code: "APP.NOT_FOUND" = error.identity.code
      expect(code).toBe("APP.NOT_FOUND")
    }
  })
  it("types the codes from definitions and produced parsers", () => {
    const [, error] = tryCatch(
      () => {
        throw new Error("x")
      },
      { definitions: [catalog], parsers: [createStripeErrorParser()] },
    )
    if (error === undefined) throw new Error("expected error")
    const code = error.identity.code
    expect(code).toBe("CORE.UNKNOWN")
    // @ts-expect-error a code no definition declares is not in the type
    const bad: typeof code = "NOPE.NOPE"
    void bad
  })
  it("never throws for any thrown value", () => {
    for (const v of [
      null,
      undefined,
      1,
      "s",
      Symbol("x"),
      {},
      [],
      new Proxy(
        {},
        {
          get() {
            throw new Error("t")
          },
        },
      ),
    ]) {
      const [, e] = tryCatch(() => {
        throw v
      })
      expect(e?.identity.code).toBe("CORE.UNKNOWN")
    }
  })
  it("rejects non-function non-thenable work with CORE.INVALID_INPUT and never throws on bad options", async () => {
    const [, e] = await tryCatch(5 as never)
    expect(e?.identity.code).toBe("CORE.INVALID_INPUT")
    const [, e2] = await tryCatch(() => 1, { timeoutMs: "x" as never })
    expect(e2?.identity.code).toBe("CORE.INVALID_INPUT")
  })
  it("handles promises, rejections and thenables that misbehave", async () => {
    expect((await tryCatch(Promise.resolve(1)))[0]).toBe(1)
    const [, rejected] = await tryCatch(
      Promise.reject(Object.assign(new Error("x"), { code: "ABORT_ERR" })),
    )
    expect(rejected?.identity.code).toBe("CORE.CANCELLED")
    const twice = {
      then(res: (v: number) => void) {
        res(1)
        res(2)
      },
    } as unknown as PromiseLike<number>
    expect((await tryCatch(twice))[0]).toBe(1)
    const throwsThen = {
      get then(): never {
        throw new Error("t")
      },
    }
    const [, e] = await tryCatch(throwsThen as never)
    expect(e).toBeDefined()
  })
  it("times out and aborts, and tells the work through its signal", async () => {
    let seen = false
    const [, timedOut] = await tryCatch(
      ({ signal }) =>
        new Promise<void>((r) => {
          signal.addEventListener("abort", () => {
            seen = true
          })
          setTimeout(r, 200)
        }),
      { timeoutMs: 10 },
    )
    expect(timedOut?.identity.code).toBe("CORE.TIMEOUT")
    expect(seen).toBe(true)
    const ctl = new AbortController()
    const p = tryCatch(new Promise((r) => setTimeout(r, 200)), { signal: ctl.signal })
    ctl.abort()
    expect((await p)[1]?.identity.code).toBe("CORE.CANCELLED")
    const pre = new AbortController()
    pre.abort()
    let ran = false
    const [, e] = await tryCatch(
      () => {
        ran = true
        return 1
      },
      { signal: pre.signal },
    )
    expect(ran).toBe(false)
    expect(e?.identity.code).toBe("CORE.CANCELLED")
  })
  it("a custom catch-all parser cannot reinterpret a timeout", async () => {
    const parsers = createParserRegistry([
      { id: "all", priority: 9, contract: 1 as const, match: () => true, parse: () => undefined },
    ])
    const [, e] = await tryCatch(new Promise((r) => setTimeout(r, 100)), { timeoutMs: 5, parsers })
    expect(e?.identity.code).toBe("CORE.TIMEOUT")
  })
  it("can return the public serialized form", () => {
    const [, e] = tryCatch(
      () => {
        throw new Error("secret")
      },
      { serialize: {} },
    )
    expect(e).toBeDefined()
    expect(JSON.stringify(e)).not.toMatch(/secret|diagnostics/)
  })
  it("returns aggregate errors with children", () => {
    const [, e] = tryCatch(
      () => {
        throw new AggregateError([new Error("a"), notFound.create()], "many")
      },
      { definitions: [catalog] },
    )
    expect(e?.aggregate?.errors.map((x) => x.identity.code)).toEqual([
      "CORE.UNKNOWN",
      "APP.NOT_FOUND",
    ])
  })
})
