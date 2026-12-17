import { afterEach, describe, expect, it, vi } from "vitest"
import {
  CORE_UNKNOWN,
  createRedactionPolicy,
  defineError,
  err,
  fail,
  internalDefect,
  isAnyError,
  isError,
  isErr,
  isOk,
  normalizeError,
  tryCatch,
  type AbortSignalLike,
  type ErrorParser,
  type Result,
} from "../src/index.js"

const definition = defineError({
  namespace: "APP",
  code: "EXACT",
  category: "not-found",
  publicMessage: "Missing.",
  parameters: { note: { type: "text", reason: "test" } },
  troubleshooting: null,
})

const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout

/** Fails fast when a result never arrives. */
async function within<T>(promise: T | PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_ok, no) => {
    timer = realSetTimeout(() => no(new Error("no result")), 1000)
  })
  try {
    return await Promise.race([promise, limit])
  } finally {
    realClearTimeout(timer)
  }
}

const never = (): Promise<number> => new Promise<number>(() => {})

function fakeSignal(): {
  readonly signal: AbortSignalLike
  readonly added: [string, () => void][]
  readonly removed: [string, () => void][]
} {
  const added: [string, () => void][] = []
  const removed: [string, () => void][] = []
  const signal: AbortSignalLike = {
    aborted: false,
    addEventListener: (type, listener) => void added.push([type, listener]),
    removeEventListener: (type, listener) => void removed.push([type, listener]),
  }
  return { signal, added, removed }
}

const parameterOf = (result: Result<unknown>): unknown =>
  result[1]?.diagnostics?.metadata?.["parameter"]

const thrower = (): never => {
  throw definition.create({
    parameters: { note: "n1" },
    details: { a: "b" },
    cause: new Error("root"),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("identity checks", () => {
  it("is false without an error", () => {
    expect(isError(undefined, definition)).toBe(false)
    expect(isAnyError(undefined, [definition])).toBe(false)
  })
})

describe("abort controller", { timeout: 5000 }, () => {
  it("uses the platform AbortController and aborts with its own reason", async () => {
    let seen: unknown
    await within(
      tryCatch(
        ({ signal }) => {
          seen = signal
          return never()
        },
        { timeoutMs: 1 },
      ),
    )
    expect(seen).toBeInstanceOf(AbortSignal)
    expect((seen as AbortSignal).reason).toMatchObject({ name: "AbortError" })
  })

  it("constructs the controller with no arguments", () => {
    const given: unknown[][] = []
    class Fake {
      readonly signal = fakeSignal().signal
      constructor(...args: unknown[]) {
        given.push(args)
      }
      abort(): void {}
    }
    vi.stubGlobal("AbortController", Fake)
    expect(tryCatch(() => 1)).toEqual([1, undefined])
    expect(given).toEqual([[]])
  })
})

describe("thenables", { timeout: 5000 }, () => {
  it("waits for a function that has a then", async () => {
    const work = (): unknown =>
      Object.assign(() => {}, { then: (ok: (v: number) => void) => ok(5) })
    const result = tryCatch(work as () => Promise<number>)
    expect(await within(result)).toEqual([5, undefined])
  })

  it("accepts a then that returns nothing and answers later", async () => {
    const work = {
      then(ok: (v: number) => void) {
        queueMicrotask(() => ok(1))
      },
    } as unknown as PromiseLike<number>
    expect(await within(tryCatch(work))).toEqual([1, undefined])
  })
})

describe("signal shape", { timeout: 5000 }, () => {
  const members = {
    aborted: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const bad: unknown[] = [
    null,
    Object.assign(() => {}, members),
    { ...members, addEventListener: 1 },
    { ...members, removeEventListener: 1 },
    { ...members, aborted: "no" },
    {
      ...members,
      get aborted(): never {
        throw new Error("x")
      },
    },
  ]

  it.each(bad)("refuses signal %#", async (signal) => {
    const result = await within(tryCatch(never(), { signal: signal as never }))
    expect(result[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(parameterOf(result)).toBe("options.signal")
  })

  it("treats a signal that stops answering as not fired", async () => {
    let reads = 0
    const signal = {
      ...members,
      get aborted(): boolean {
        if (reads++ === 0) return false
        throw new Error("gone")
      },
    }
    expect(await within(tryCatch(() => 3, { signal }))).toEqual([3, undefined])
  })
})

describe("unusable options", () => {
  it("answers synchronously for a sync function when options cannot be read", () => {
    const options = {
      get timeoutMs(): never {
        throw new Error("x")
      },
    }
    const result = tryCatch(() => 1, options as never) as unknown as Result<unknown>
    expect(Array.isArray(result)).toBe(true)
    expect(result[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(parameterOf(result)).toBe("options")
  })

  it("names a timeout that is not a number", async () => {
    const result = await within(tryCatch(never(), { timeoutMs: "5" as never }))
    expect(parameterOf(result)).toBe("options.timeoutMs")
  })

  it("leaves diagnostics out when normalize options are invalid", () => {
    const [, error] = tryCatch(thrower, { limits: { maxCauseDepth: 0 } })
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
    expect(error?.diagnostics).toBeUndefined()
  })
})

describe("core outcomes and caller parsers", { timeout: 5000 }, () => {
  const all: ErrorParser = {
    id: "all",
    priority: 9,
    contract: 1 as const,
    match: () => true,
    parse: () => ({ definition: CORE_UNKNOWN }),
  }

  it("are not reinterpreted by parsers", async () => {
    const result = await within(tryCatch(5 as never, { parsers: [all] }))
    expect(result[1]?.identity.code).toBe("CORE.INVALID_INPUT")
  })

  it("ignore a forced parser", async () => {
    const result = await within(tryCatch(5 as never, { parsers: [all], parser: "all" }))
    expect(result[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(parameterOf(result)).toBe("work")
  })

  it("ignore caller definitions", async () => {
    const result = await within(tryCatch(5 as never, { definitions: [{} as never] }))
    expect(parameterOf(result)).toBe("work")
  })
})

describe("waiting", { timeout: 5000 }, () => {
  it("releases the signal listener exactly once", async () => {
    const { signal, added, removed } = fakeSignal()
    let settle: (v: number) => void = () => {}
    const result = tryCatch(
      new Promise<number>((ok) => {
        settle = ok
      }),
      { signal },
    )
    expect(added.map(([type]) => type)).toEqual(["abort"])
    added[0]?.[1]()
    expect((await within(result))[1]?.identity.code).toBe("CORE.CANCELLED")
    settle(1)
    await new Promise((ok) => setTimeout(ok, 0))
    expect(removed).toHaveLength(1)
    expect(removed[0]?.[0]).toBe("abort")
    expect(removed[0]?.[1]).toBe(added[0]?.[1])
  })

  it("cancels at once for a fired signal, without listening", async () => {
    const { added, removed, signal } = fakeSignal()
    const fired = { ...signal, aborted: true }
    const result = await within(tryCatch(never(), { signal: fired }))
    expect(result[1]?.identity.code).toBe("CORE.CANCELLED")
    expect(added).toHaveLength(0)
    expect(removed).toHaveLength(0)
  })

  it("reports a signal that cannot be listened to", async () => {
    const signal = {
      aborted: false,
      addEventListener: () => {
        throw new Error("deaf")
      },
      removeEventListener: () => {},
    }
    const [, error] = await within(tryCatch(never(), { signal, diagnostics: "full" }))
    expect(error?.diagnostics?.message).toBe("deaf")
  })

  it("answers a sync function that waits", async () => {
    expect(await within(tryCatch(() => 7, { timeoutMs: 100 }))).toEqual([7, undefined])
  })

  it("times out", async () => {
    const [, error] = await within(tryCatch(never(), { timeoutMs: 5 }))
    expect(error?.identity.code).toBe("CORE.TIMEOUT")
    expect(error?.diagnostics?.metadata?.["timeoutMs"]).toBe(5)
  })

  const timers = (): { readonly set: number[]; readonly cleared: unknown[] } => {
    const set: number[] = []
    const cleared: unknown[] = []
    vi.stubGlobal("setTimeout", (_run: () => void, ms: number) => {
      set.push(ms)
      return "handle"
    })
    vi.stubGlobal("clearTimeout", (handle: unknown) => void cleared.push(handle))
    return { set, cleared }
  }

  it.each([
    [2_147_483_647, [2_147_483_647]],
    [2_147_483_648, []],
    [-5, [0]],
  ])("sets the timer for %d ms", async (timeoutMs, expected) => {
    const { set, cleared } = timers()
    const result = tryCatch(Promise.resolve(1), { timeoutMs })
    await result
    vi.unstubAllGlobals()
    expect(set).toEqual(expected)
    expect(cleared).toEqual(expected.map(() => "handle"))
  })

  it("sets and clears no timer for a signal alone", async () => {
    const { set, cleared } = timers()
    await tryCatch(Promise.resolve(1), { signal: fakeSignal().signal })
    vi.unstubAllGlobals()
    expect(set).toEqual([])
    expect(cleared).toEqual([])
  })

  it("still answers without clearTimeout", async () => {
    vi.stubGlobal("clearTimeout", undefined)
    const result = tryCatch(Promise.resolve(1), { timeoutMs: 5 })
    expect(await within(result)).toEqual([1, undefined])
  })
})

describe("serialize options", { timeout: 5000 }, () => {
  const run = (serialize: unknown): ReturnType<typeof normalizeError> => {
    const [, error] = tryCatch(thrower, {
      definitions: [definition],
      context: { requestId: "r1" },
      diagnostics: "full",
      serialize: serialize as never,
    })
    if (error === undefined) throw new Error("expected an error")
    return error
  }
  const redaction = createRedactionPolicy({ keys: ["note"], replacement: "[HIDDEN]" })

  it("are honoured when they work", () => {
    const error = run({ diagnostics: true, redaction })
    expect(error.diagnostics?.message).toBe("Missing.")
    expect(error.public.parameters).toEqual({ note: "n1" })
  })

  it("are retried without diagnostics, keeping the rest", () => {
    let reads = 0
    const error = run({
      redaction,
      get limits() {
        if (reads++ === 0) throw new Error("once")
        return {}
      },
    })
    expect(error.diagnostics).toBeUndefined()
    expect(error.public.parameters).toEqual({ note: "n1" })
    expect(reads).toBe(2)
  })

  it("keep the redaction rules when the limits are invalid", () => {
    const error = run({ diagnostics: true, redaction, limits: { maxCauseDepth: 0 } })
    expect(error.diagnostics).toBeUndefined()
    expect(error.public.parameters).toEqual({ note: "n1" })
    expect(error.context).toEqual({ requestId: "r1" })
    expect(error.causes).toHaveLength(1)
  })

  const broken: unknown[] = [
    { redaction: {} },
    { redaction: 5 },
    {
      get redaction(): never {
        throw new Error("x")
      },
    },
  ]

  it.each(broken)("publish no values when the rules fail %#", (serialize) => {
    const error = run(serialize)
    expect(error.identity.code).toBe("APP.EXACT")
    expect(error.public).toEqual({ message: "Missing.", messageId: "app.exact" })
    expect(error.causes).toEqual([])
    expect(error.context).toBeUndefined()
    expect(error.diagnostics).toBeUndefined()
  })

  it("keep aggregate children, which hold definition text only", () => {
    const [, error] = tryCatch(
      () => {
        throw new AggregateError([new Error("a")], "many")
      },
      { serialize: { redaction: {} as never } },
    )
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
    expect(error?.aggregate?.errors[0]?.public.message).toBe(error?.public.message)
    expect(JSON.stringify(error?.aggregate)).not.toContain('"a"')
  })

  it("resolve a rejected promise even when the rules fail", async () => {
    const [, error] = await within(
      tryCatch(Promise.reject(new Error("x")), { serialize: { redaction: {} as never } }),
    )
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
  })
})

describe("result helpers", () => {
  const good = { identity: { code: "A.B" }, public: { message: "m" }, causes: [] }
  const partial: unknown[] = [
    null,
    undefined,
    {},
    { public: good.public, causes: [] },
    { identity: good.identity, causes: [] },
    { ...good, identity: { code: 1 } },
    { ...good, public: { message: 1 } },
    { identity: good.identity, public: good.public },
  ]

  it.each(partial)("err refuses value %#", (value) => {
    expect(err(value as ReturnType<typeof normalizeError>)[1].identity.code).toBe(
      "CORE.INVALID_INPUT",
    )
  })

  it("err keeps a value with all parts", () => {
    expect(err(good as never)[1]).toBe(good)
  })

  it("reads only pairs of two", () => {
    expect(isOk([1, undefined])).toBe(true)
    expect(isOk([1] as never)).toBe(false)
    expect(isOk([1, undefined, 3] as never)).toBe(false)
    expect(isOk({ 0: 1, length: 2 } as never)).toBe(false)
  })

  it("takes the rejection of a promise given as the error", () => {
    const calls: unknown[][] = []
    const thenable = { then: (...args: unknown[]) => void calls.push(args) }
    expect(isErr([undefined, thenable])).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.[0]).toBeUndefined()
    expect(typeof calls[0]?.[1]).toBe("function")
  })

  it("fail keeps the code when the options are invalid", () => {
    const [, error] = fail(definition, undefined, { limits: { maxCauseDepth: 0 } })
    expect(error.identity.code).toBe("APP.EXACT")
  })

  it("internalDefect records what was thrown as the cause", () => {
    expect(internalDefect()[1].causes).toEqual([])
    const [, error] = internalDefect(new Error("why"))
    expect(error.causes.map((c) => c.diagnostics?.message)).toEqual([undefined])
    expect(error.causes.map((c) => c.diagnostics?.thrownType)).toEqual(["Error"])
  })
})
