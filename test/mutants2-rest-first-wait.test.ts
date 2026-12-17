// Every way a guarded wait ends, each raced against a short limit. A wait that never settles fails here at
// once. `vitest.config.ts` runs this file before the others, so no other test waits on a broken path first.
import { afterEach, describe, expect, it, vi } from "vitest"
import { runWork, type AbortSignalLike, type WaitOutcomes } from "../src/wait/index.js"

vi.setConfig({ testTimeout: 3_000, hookTimeout: 3_000 })

const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout

afterEach(() => {
  vi.unstubAllGlobals()
})

const HUNG = "never settled"
const soon = async (work: unknown): Promise<unknown> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise((done) => {
    timer = realSetTimeout(() => done(HUNG), 500)
  })
  try {
    return await Promise.race([work, limit])
  } finally {
    realClearTimeout(timer)
  }
}

const outcomes: WaitOutcomes<string> = {
  succeeded: (data) => `ok:${String(data)}`,
  thrown: (thrown) => `thrown:${String(thrown)}`,
  cancelled: () => "cancelled",
  timedOut: (ms) => `timeout:${ms}`,
  noTimer: () => "no timer",
}
const never = (): Promise<unknown> => new Promise<unknown>(() => undefined)
const run = (work: unknown, signal?: AbortSignalLike, timeoutMs?: number): Promise<unknown> =>
  soon(runWork(work, false, true, signal, timeoutMs, outcomes))

describe("a wait settles", () => {
  it("for a finished value", async () => {
    expect(await run(5)).toBe("ok:5")
    expect(await run(5, new AbortController().signal, 1_000)).toBe("ok:5")
    const fired = new AbortController()
    fired.abort()
    expect(await run(5, fired.signal)).toBe("cancelled")
  })
  it("for work that fulfils or rejects", async () => {
    expect(await run(Promise.resolve(1))).toBe("ok:1")
    expect(await run(Promise.reject("no"))).toBe("thrown:no")
  })
  it("for a signal that fires while it waits, and aborts the controller", async () => {
    const outer = new AbortController()
    let told = false
    const waiting = runWork(
      ({ signal }: { signal: AbortSignalLike }) => {
        signal.addEventListener("abort", () => {
          told = true
        })
        return never()
      },
      true,
      true,
      outer.signal,
      undefined,
      outcomes,
    )
    outer.abort()
    expect(await soon(waiting)).toBe("cancelled")
    expect(told).toBe(true)
  })
  it("for a signal that has already fired", async () => {
    const fired = new AbortController()
    fired.abort()
    expect(await run(never(), fired.signal)).toBe("cancelled")
  })
  it("at the time limit", async () => {
    expect(await run(never(), undefined, 5)).toBe("timeout:5")
  })
  it("when clearTimeout is missing", async () => {
    vi.stubGlobal("clearTimeout", undefined)
    expect(await run(Promise.resolve(2), undefined, 1)).toBe("ok:2")
  })
  it("when there is no setTimeout", async () => {
    vi.stubGlobal("setTimeout", undefined)
    expect(await run(never(), undefined, 5)).toBe("no timer")
  })
  it("when reading then fails", async () => {
    const hostile = Object.defineProperty({}, "then", {
      get: () => {
        throw "unreadable"
      },
    })
    expect(await run(hostile)).toBe("thrown:unreadable")
  })
})
