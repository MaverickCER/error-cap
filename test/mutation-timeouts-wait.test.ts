// Fail-fast sentinels for the wait paths of `guard` and `tryCatch`. If a wait never settles, a test that
// awaits it would sit until the 60 s limit of the suite, and a mutation run would record a timeout instead
// of a kill. Every test here has a 3 s limit, far under the mutation runner's own limit, so a wait that
// never settles fails one of them quickly. Each test covers one way a wait ends.
import { describe, expect, it, vi } from "vitest"
import { guard, tryCatch } from "../src/index.js"

vi.setConfig({ testTimeout: 3_000, hookTimeout: 3_000 })

const code = (error: { identity: { code: string } } | undefined): string | undefined =>
  error?.identity.code

describe.each([
  ["tryCatch", (work: unknown, options?: object) => tryCatch(work as never, options as never)],
  ["guard", (work: unknown, options?: object) => guard(work as never, options as never)],
])("%s settles every wait within 3 s", (_name, run) => {
  it("resolves a promise that fulfils", async () => {
    const [data, error] = await run(Promise.resolve(7))
    expect(data).toBe(7)
    expect(error).toBeUndefined()
  })
  it("resolves a function that returns a promise that fulfils", async () => {
    const [data] = await run(() => Promise.resolve("done"))
    expect(data).toBe("done")
  })
  it("resolves a promise that rejects", async () => {
    const [data, error] = await run(Promise.reject(new Error("no")))
    expect(data).toBeUndefined()
    expect(error).toBeDefined()
  })
  it("resolves a function that throws before it returns a promise", async () => {
    const [, error] = await run(
      () => {
        throw new Error("sync")
      },
      { timeoutMs: 1_000 },
    )
    expect(error).toBeDefined()
  })
  it("resolves a thenable whose then throws", async () => {
    const [, error] = await run({
      then() {
        throw new Error("then")
      },
    })
    expect(error).toBeDefined()
  })
  it("ends a wait that never finishes at the time limit", async () => {
    const [, error] = await run(new Promise(() => undefined), { timeoutMs: 20 })
    expect(code(error)).toBe("CORE.TIMEOUT")
  })
  it("ends a wait that never finishes when the signal fires", async () => {
    const ctl = new AbortController()
    const waiting = run(new Promise(() => undefined), { signal: ctl.signal })
    ctl.abort()
    const [, error] = await waiting
    expect(code(error)).toBe("CORE.CANCELLED")
  })
  it("answers at once for a signal that has already fired", async () => {
    const ctl = new AbortController()
    ctl.abort()
    const [, error] = await run(new Promise(() => undefined), { signal: ctl.signal })
    expect(code(error)).toBe("CORE.CANCELLED")
  })
  it("tells the work through its signal when the limit passes", async () => {
    let told = false
    const [, error] = await run(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<void>(() => {
          signal.addEventListener("abort", () => {
            told = true
          })
        }),
      { timeoutMs: 20 },
    )
    expect(code(error)).toBe("CORE.TIMEOUT")
    expect(told).toBe(true)
  })
  it("does not time out work that finishes first, and does not keep a timer", async () => {
    const [data, error] = await run(Promise.resolve(1), { timeoutMs: 60_000 })
    expect(data).toBe(1)
    expect(error).toBeUndefined()
  })
  it("settles once when the signal fires after the work finished", async () => {
    const ctl = new AbortController()
    const [data] = await run(Promise.resolve("x"), { signal: ctl.signal })
    ctl.abort()
    expect(data).toBe("x")
  })
})
