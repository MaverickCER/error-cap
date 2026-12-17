import { afterEach, describe, expect, it, vi } from "vitest"
import {
  CORE_CANCELLED,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  createRedactionPolicy,
  defineError,
  guard,
  isBuiltError,
  type NormalizedError,
} from "../src/index.js"
import {
  adopted,
  discard,
  isAborted,
  isSignal,
  isThenable,
  MAX_TIMER_MS,
  newController,
} from "../src/wait/index.js"

type Pair = readonly [unknown, NormalizedError | undefined]
// The overloads cannot express every call these tests make.
const run = guard as unknown as (work: unknown, options?: unknown) => Pair | Promise<Pair>

const Custom = defineError({
  namespace: "MUTG",
  code: "STORE_FAILED",
  category: "unknown",
  publicMessage: "Store failed.",
  troubleshooting: null,
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const meta = (pair: Pair) => pair[1]?.diagnostics?.metadata

describe("guard arguments", () => {
  it("names options that cannot be read, and answers at once for a plain function", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("no")
        },
      },
    )
    const pair = run(() => 1, hostile) as Pair
    expect(Array.isArray(pair)).toBe(true)
    expect(pair[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(meta(pair)).toEqual({ parameter: "options", expected: "an object" })
  })

  it("names a signal that is not one, and answers with a promise", async () => {
    const answer = run(() => 1, { signal: {} })
    expect(answer).toBeInstanceOf(Promise)
    const pair = await answer
    expect(meta(pair)).toEqual({ parameter: "options.signal", expected: "an AbortSignal" })
  })

  it("names a time limit that is not a number", async () => {
    const pair = await run(() => 1, { timeoutMs: "5" })
    expect(meta(pair)).toEqual({ parameter: "options.timeoutMs", expected: "a number" })
    expect((await run(() => 1, { timeoutMs: undefined }))[0]).toBe(1)
  })

  it("names work that is neither a function nor a promise, and accepts a thenable", async () => {
    const pair = await run(5)
    expect(meta(pair)).toEqual({ parameter: "work", expected: "a function or a promise" })
    expect(((await run(Promise.resolve(7))) as Pair)[0]).toBe(7)
    expect(((await run({ then: (ok: (v: number) => void) => ok(3) })) as Pair)[0]).toBe(3)
  })

  it("still handles a rejecting promise it refuses, so nothing is left unhandled", async () => {
    const pair = await run(Promise.reject(new Error("late")), { signal: {} })
    expect(meta(pair)?.["parameter"]).toBe("options.signal")
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  it("reports the error with the options it was given", async () => {
    const seen: NormalizedError[] = []
    const pair = (await run(5, {
      onError: (e: NormalizedError) => seen.push(e),
      context: { requestId: "r9" },
      groups: ["gx"],
    })) as Pair
    expect(seen).toEqual([pair[1]])
    expect(pair[1]?.context).toEqual({ requestId: "r9" })
    expect(pair[1]?.groups).toEqual(expect.arrayContaining(["gx"]))
  })
})

describe("guard options reach the error", () => {
  const throwing = () => {
    throw Object.assign(new RangeError("hidden"), { code: "ABCDEFGHIJ" })
  }

  it("passes context, groups, redaction and limits to the built error", () => {
    const pair = run(throwing, {
      context: { requestId: "r1" },
      groups: ["gy"],
      redaction: createRedactionPolicy({ patterns: [/EFG/] }),
      limits: { maxStringLength: 6 },
    }) as Pair
    const error = pair[1]
    expect(error?.context).toEqual({ requestId: "r1" })
    expect(error?.groups).toEqual(expect.arrayContaining(["gy"]))
    expect(error?.diagnostics?.originalCode).toBe("ABCD[R")
    expect(error?.truncated).toContainEqual({
      kind: "string-length",
      where: "diagnostics.originalCode",
    })
  })

  it("keeps the thrown type and code by default, and no diagnostics when off", () => {
    const pair = run(throwing) as Pair
    expect(pair[1]?.identity.code).toBe("CORE.UNKNOWN")
    expect(pair[1]?.diagnostics?.thrownType).toBe("RangeError")
    expect(pair[1]?.diagnostics?.originalCode).toBe("ABCDEFGHIJ")
    expect(pair[1]?.diagnostics).not.toHaveProperty("message")
    const off = run(throwing, { diagnostics: "off" }) as Pair
    expect(off[1]).not.toHaveProperty("diagnostics")
    const named = run(throwing, { definition: Custom }) as Pair
    expect(named[1]?.identity.code).toBe("MUTG.STORE_FAILED")
    const notADefinition = run(throwing, { definition: { identity: {} } }) as Pair
    expect(notADefinition[1]?.identity.code).toBe(CORE_UNKNOWN.identity.code)
  })

  it("gives an error with no thrown value no thrown type", async () => {
    const ac = new AbortController()
    ac.abort()
    const pair = (await run(() => 1, { signal: ac.signal })) as Pair
    expect(pair[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
    expect(pair[1]?.diagnostics ?? {}).not.toHaveProperty("thrownType")
  })

  it("returns frozen pairs", async () => {
    expect(Object.isFrozen(run(() => 1))).toBe(true)
    expect(Object.isFrozen(run(throwing))).toBe(true)
    expect(Object.isFrozen(await run(Promise.resolve(1)))).toBe(true)
  })
})

describe("onError", () => {
  it("is called once with the error, and a throw or rejection from it changes nothing", async () => {
    const seen: NormalizedError[] = []
    const pair = run(
      () => {
        throw new Error("x")
      },
      { onError: (e: NormalizedError) => seen.push(e) },
    ) as Pair
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBe(pair[1])
    const thrower = run(
      () => {
        throw new Error("x")
      },
      {
        onError: () => {
          throw new Error("callback")
        },
      },
    ) as Pair
    expect(isBuiltError(thrower[1])).toBe(true)
    const rejecting = run(
      () => {
        throw new Error("x")
      },
      { onError: () => Promise.reject(new Error("late")) },
    ) as Pair
    expect(isBuiltError(rejecting[1])).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
})

describe("running the work", () => {
  it("returns the value of plain work at once, and a promise when a signal or limit is given", async () => {
    expect(run(() => 5)).toEqual([5, undefined])
    const ac = new AbortController()
    const withSignal = run(() => 5, { signal: ac.signal })
    expect(withSignal).toBeInstanceOf(Promise)
    expect(await withSignal).toEqual([5, undefined])
    const withLimit = run(() => 6, { timeoutMs: 1000 })
    expect(withLimit).toBeInstanceOf(Promise)
    expect(await withLimit).toEqual([6, undefined])
  })

  it("returns a failure for sync work that throws, as a promise when it waits", async () => {
    const boom = () => {
      throw new Error("x")
    }
    expect(Array.isArray(run(boom))).toBe(true)
    const waiting = run(boom, { timeoutMs: 50 })
    expect(waiting).toBeInstanceOf(Promise)
    expect(((await waiting) as Pair)[1]?.identity.code).toBe("CORE.UNKNOWN")
  })

  it("turns a rejection or a thenable that cannot be read into a failure", async () => {
    const rejected = (await run(() => Promise.reject(new TypeError("no")))) as Pair
    expect(rejected[1]?.diagnostics?.thrownType).toBe("TypeError")
    const hostile = {
      get then(): never {
        throw new Error("no")
      },
    }
    const broken = (await run(hostile)) as Pair
    expect(broken[1]?.identity.code).toBe("CORE.UNKNOWN")
    const returnsRejection = {
      then: () => Promise.reject(new Error("inner")),
    }
    const chained = (await run(returnsRejection)) as Pair
    expect(chained[1]?.identity.code).toBe("CORE.UNKNOWN")
  })

  it("gives the work a signal that fires when it stops waiting", async () => {
    let seen: { aborted: boolean } | undefined
    const pair = (await run(
      (context: { signal: { aborted: boolean } }) => {
        seen = context.signal
        return new Promise(() => {})
      },
      { timeoutMs: 10 },
    )) as Pair
    expect(pair[1]?.identity.code).toBe(CORE_TIMEOUT.identity.code)
    expect(seen?.aborted).toBe(true)
    expect(meta(pair)).toEqual({ timeoutMs: 10 })
    const ac = new AbortController()
    let inner: { aborted: boolean } | undefined
    const answer = run(
      (context: { signal: { aborted: boolean } }) => {
        inner = context.signal
        return new Promise(() => {})
      },
      { signal: ac.signal },
    ) as Promise<Pair>
    ac.abort()
    const cancelled = await answer
    expect(cancelled[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
    expect(inner?.aborted).toBe(true)
  })

  it("does not run the work when the signal has already fired", async () => {
    const ac = new AbortController()
    ac.abort()
    const work = vi.fn(() => 1)
    const pair = (await run(work, { signal: ac.signal })) as Pair
    expect(work).not.toHaveBeenCalled()
    expect(pair[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
    const promised = (await run(Promise.resolve(1), { signal: ac.signal })) as Pair
    expect(promised[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
  })

  it("reports a cancellation that happens while sync work runs", async () => {
    const ac = new AbortController()
    const pair = (await run(
      () => {
        ac.abort()
        return 1
      },
      { signal: ac.signal },
    )) as Pair
    expect(pair[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
  })

  it("lets the first outcome win", async () => {
    const ac = new AbortController()
    const pair = (await run(() => Promise.resolve("done"), { signal: ac.signal })) as Pair
    expect(pair).toEqual(["done", undefined])
    ac.abort()
    expect(pair[0]).toBe("done")
  })
})

describe("the signal and the time limit", () => {
  const fakeSignal = (over: Record<string, unknown> = {}) => {
    const log: string[] = []
    const listeners: (() => void)[] = []
    const signal = {
      aborted: false,
      addEventListener: (type: string, l: () => void) => {
        log.push(`add:${type}`)
        listeners.push(l)
      },
      removeEventListener: (type: string) => {
        log.push(`remove:${type}`)
      },
      ...over,
    }
    return { signal, log, listeners }
  }

  it("listens for abort and stops listening once it has an answer", async () => {
    const { signal, log } = fakeSignal()
    await run(() => Promise.resolve(1), { signal })
    expect(log).toEqual(["add:abort", "remove:abort"])
  })

  it("still answers when the signal cannot stop listening", async () => {
    const { signal } = fakeSignal({
      removeEventListener: () => {
        throw new Error("no")
      },
    })
    expect(await run(() => Promise.resolve(1), { signal })).toEqual([1, undefined])
  })

  it("fails when the signal cannot be listened to", async () => {
    const { signal } = fakeSignal({
      addEventListener: () => {
        throw new Error("no")
      },
    })
    const pair = (await run(() => Promise.resolve(1), { signal })) as Pair
    expect(pair[1]?.identity.code).toBe("CORE.UNKNOWN")
  })

  it("sets no timer when the signal answers while it is being listened to", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout")
    const { signal } = fakeSignal({
      addEventListener: (_t: string, l: () => void) => l(),
    })
    const pair = (await run(() => new Promise(() => {}), { signal, timeoutMs: 5000 })) as Pair
    expect(pair[1]?.identity.code).toBe(CORE_CANCELLED.identity.code)
    expect(timers.mock.calls.filter((c) => c[1] === 5000)).toEqual([])
  })

  it("keeps the time limit in range", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout")
    await run(() => Promise.resolve(1), { timeoutMs: MAX_TIMER_MS })
    expect(timers.mock.calls.map((c) => c[1])).toContain(MAX_TIMER_MS)
    timers.mockClear()
    await run(() => Promise.resolve(1), { timeoutMs: MAX_TIMER_MS + 1 })
    expect(timers.mock.calls.map((c) => c[1])).not.toContain(MAX_TIMER_MS + 1)
    await run(() => Promise.resolve(1), { timeoutMs: Number.NaN })
    await run(() => Promise.resolve(1), { timeoutMs: Number.POSITIVE_INFINITY })
    expect(timers.mock.calls.map((c) => c[1])).not.toContain(Number.POSITIVE_INFINITY)
    timers.mockClear()
    await run(() => Promise.resolve(1), { timeoutMs: -5 })
    expect(timers.mock.calls.map((c) => c[1])).toContain(0)
  })

  it("waits as long as it was told", async () => {
    const pair = (await run(() => new Promise((ok) => setTimeout(() => ok("late"), 30)), {
      timeoutMs: 2000,
    })) as Pair
    expect(pair).toEqual(["late", undefined])
    const zero = (await run(() => new Promise(() => {}), { timeoutMs: 0 })) as Pair
    expect(zero[1]?.identity.code).toBe(CORE_TIMEOUT.identity.code)
    expect(meta(zero)).toEqual({ timeoutMs: 0 })
  })

  it("clears the timer once it has an answer, and copes with no clearTimeout", async () => {
    const clear = vi.spyOn(globalThis, "clearTimeout")
    await run(() => Promise.resolve(1), { timeoutMs: 5000 })
    expect(clear).toHaveBeenCalledTimes(1)
    clear.mockClear()
    await run(() => Promise.resolve(1))
    expect(clear).not.toHaveBeenCalled()
    vi.stubGlobal("clearTimeout", undefined)
    expect(await run(() => Promise.resolve(2), { timeoutMs: 5000 })).toEqual([2, undefined])
  })

  it("fails when there is no setTimeout to wait with", async () => {
    vi.stubGlobal("setTimeout", undefined)
    const pair = (await run(() => new Promise(() => {}), { timeoutMs: 100 })) as Pair
    expect(pair[1]?.identity.code).toBe("CORE.UNSUPPORTED_RUNTIME")
    expect(meta(pair)).toEqual({ feature: "setTimeout" })
  })
})

describe("wait helpers", () => {
  it("builds a controller whose signal fires once", () => {
    const c = newController()
    expect(c.signal.aborted).toBe(false)
    c.abort()
    expect(c.signal.aborted).toBe(true)
  })

  it("falls back to its own controller when there is none or it cannot be built", () => {
    for (const stub of [
      undefined,
      class {
        constructor() {
          throw new Error("no")
        }
      },
    ]) {
      vi.stubGlobal("AbortController", stub)
      const c = newController()
      const calls: number[] = []
      const listener = () => calls.push(1)
      expect(c.signal.aborted).toBe(false)
      c.signal.addEventListener("abort", listener)
      c.signal.addEventListener("abort", listener)
      c.abort()
      c.abort()
      expect(c.signal.aborted).toBe(true)
      expect(calls).toEqual([1])
      const d = newController()
      d.signal.addEventListener("abort", listener)
      d.signal.removeEventListener("abort", listener)
      d.abort()
      expect(calls).toEqual([1])
      vi.unstubAllGlobals()
    }
  })

  it("recognises a signal by its shape", () => {
    expect(isSignal(new AbortController().signal)).toBe(true)
    const shaped = { aborted: false, addEventListener() {}, removeEventListener() {} }
    expect(isSignal(shaped)).toBe(true)
    for (const bad of [
      null,
      undefined,
      5,
      {},
      { ...shaped, aborted: "no" },
      { ...shaped, addEventListener: 1 },
      { ...shaped, removeEventListener: undefined },
      new Proxy(
        {},
        {
          get() {
            throw new Error("no")
          },
        },
      ),
    ])
      expect(isSignal(bad)).toBe(false)
  })

  it("recognises thenables and fired signals", () => {
    expect(isThenable(Promise.resolve())).toBe(true)
    expect(isThenable(Object.assign(() => {}, { then() {} }))).toBe(true)
    expect(
      isThenable({
        get then(): never {
          throw new Error("no")
        },
      }),
    ).toBe(true)
    for (const bad of [null, undefined, 1, "x", {}, { then: 1 }])
      expect(isThenable(bad)).toBe(false)
    expect(isAborted(undefined)).toBe(false)
    expect(isAborted({ aborted: true } as never)).toBe(true)
    expect(isAborted({ aborted: "yes" } as never)).toBe(false)
    expect(
      isAborted(
        new Proxy(
          {},
          {
            get() {
              throw new Error("no")
            },
          },
        ) as never,
      ),
    ).toBe(false)
  })

  it("adopts and discards without leaving a rejection", async () => {
    discard(5)
    discard({
      get then(): never {
        throw new Error("no")
      },
    })
    discard(Promise.reject(new Error("quiet")))
    discard({ then: () => Promise.reject(new Error("quiet")) })
    await expect(adopted({ then: (ok: (v: number) => void) => ok(1) })).resolves.toBe(1)
    await expect(adopted({ then: () => Promise.reject(new Error("r")) })).rejects.toThrow("r")
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
})
