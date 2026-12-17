// Exact behaviour of the guarded waits, the safe readers, the small builder and the other runtime helpers. Every
// wait is raced against a short limit, so a wait that never settles fails here at once.
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createRedactionPolicy,
  defineError,
  guard,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"
import { runWork, type AbortSignalLike, type WaitOutcomes } from "../src/wait/index.js"
import {
  cleanString,
  Collector,
  domExceptionKind,
  newPass,
  readLength,
  readNativeStack,
  readOwnData,
  toJsonRecord,
} from "../src/safe/index.js"
import { resolveLimits } from "../src/limits/index.js"
import { buildError } from "../src/build-error/index.js"

const bad = <T = never>(value: unknown): T => value as T
const realSetTimeout = globalThis.setTimeout
const fresh = async (): Promise<typeof import("../src/index.js")> => {
  vi.resetModules()
  return import("../src/index.js")
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const HUNG = "never settled"
const soon = <T>(work: T | PromiseLike<T>): Promise<T | typeof HUNG> =>
  Promise.race([
    Promise.resolve(work),
    new Promise<typeof HUNG>((done) => {
      realSetTimeout(() => done(HUNG), 500)
    }),
  ])

const outcomes: WaitOutcomes<string> = {
  succeeded: (data) => `ok:${String(data)}`,
  thrown: (thrown) => `thrown:${String(thrown)}`,
  cancelled: () => "cancelled",
  timedOut: (ms) => `timeout:${ms}`,
  noTimer: () => "no timer",
}
const never = new Promise<unknown>(() => undefined)
const run = (work: unknown, signal?: AbortSignalLike, timeoutMs?: number) =>
  soon(runWork(work, false, true, signal, timeoutMs, outcomes))

describe("every way a wait ends", () => {
  it("fulfils", async () => {
    expect(await run(Promise.resolve(1))).toBe("ok:1")
    expect(await run(Promise.resolve(2), new AbortController().signal, 1000)).toBe("ok:2")
  })
  it("rejects", async () => {
    expect(await run(Promise.reject("no"))).toBe("thrown:no")
  })
  it("takes a settled value under a signal", async () => {
    expect(await run(3, new AbortController().signal)).toBe("ok:3")
  })
  it("is cancelled for a settled value under a fired signal", async () => {
    const ctl = new AbortController()
    ctl.abort()
    expect(await run(3, ctl.signal)).toBe("cancelled")
  })
  it("is cancelled when the signal fires later", async () => {
    const ctl = new AbortController()
    const waiting = run(never, ctl.signal)
    ctl.abort()
    expect(await waiting).toBe("cancelled")
  })
  it("is cancelled at once for a signal that has fired", async () => {
    const ctl = new AbortController()
    ctl.abort()
    expect(await run(never, ctl.signal)).toBe("cancelled")
  })
  it("times out", async () => {
    expect(await run(never, undefined, 5)).toBe("timeout:5")
    expect(await run(never, undefined, -5)).toBe("timeout:0")
  })
  it("sets no timer above the largest delay", async () => {
    const set = vi.fn(() => 1)
    vi.stubGlobal("setTimeout", set)
    const work = Promise.resolve(4)
    expect(await run(work, undefined, 2_147_483_648)).toBe("ok:4")
    expect(set).not.toHaveBeenCalled()
    expect(await run(Promise.resolve(5), undefined, 2_147_483_647)).toBe("ok:5")
    expect(set).toHaveBeenCalledTimes(1)
  })
  it("says so when there is no setTimeout", async () => {
    vi.stubGlobal("setTimeout", undefined)
    expect(await run(never, undefined, 5)).toBe("no timer")
  })
  it("still settles when there is no clearTimeout", async () => {
    vi.stubGlobal("clearTimeout", undefined)
    expect(await run(Promise.resolve(6), undefined, 1000)).toBe("ok:6")
  })
  it("reports a signal that cannot be listened to", async () => {
    const signal: AbortSignalLike = {
      aborted: false,
      addEventListener: () => {
        throw "deaf"
      },
      removeEventListener: () => undefined,
    }
    expect(await run(never, signal)).toBe("thrown:deaf")
  })
  it("keeps the options of a guarded call", async () => {
    const onError = vi.fn()
    const out = await soon(guard(() => never, { timeoutMs: 5, onError }))
    expect(out).not.toBe(HUNG)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(bad<[unknown, NormalizedError]>(out)[1].identity.code).toBe("CORE.TIMEOUT")
  })
})

describe("readers", () => {
  const limits = (max: number) =>
    newPass(resolveLimits({ maxInspectedProperties: max }), createRedactionPolicy())

  it("reads an array that fits what may be inspected, and names what it left", () => {
    const roomy = new Collector()
    expect([...readOwnData(["a"], limits(10), roomy).keys()]).toEqual(["0", "length"])
    expect(roomy.records).toStrictEqual([])
    const exact = new Collector()
    expect([...readOwnData([1, 2, 3], limits(3), exact).keys()]).toEqual(["0", "1", "2"])
    expect(exact.records).toStrictEqual([{ kind: "property-limit", omitted: 1 }])
  })

  it("answers an empty map for keys that cannot be listed", () => {
    const c = new Collector()
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("no")
        },
      },
    )
    expect(readOwnData(hostile, limits(10), c).size).toBe(0)
    expect(c.records).toStrictEqual([{ kind: "inspection-failed" }])
  })

  it("counts the elements of a typed array", async () => {
    expect(readLength(new Uint8Array(3))).toBe(3)
    vi.resetModules()
    const safe = await import("../src/safe/index.js")
    expect(safe.readLength(new Uint8Array(3))).toBe(3)
  })

  it("withholds a public string it could not search whole", () => {
    const pass = limits(10)
    pass.scan.other = 2000
    const c = new Collector()
    expect(cleanString("ab ".repeat(1000), pass, c, "public.parameters")).toBe("[REDACTED]")
    expect(c.records).toStrictEqual([{ kind: "incomplete-scan", where: "public.parameters" }])
  })

  it("hides a number that is one of the app's secrets", () => {
    const pass = newPass(resolveLimits(), createRedactionPolicy({ values: ["8675309"] }))
    expect(toJsonRecord({ n: 8675309 }, pass, new Collector(), "m", "m")).toEqual({
      n: "[REDACTED]",
    })
  })

  const nativeStackAt = (depth: number): string | undefined => {
    const error = new Error("m")
    let chain: object = Object.create(null, { name: { value: "Deep" } }) as object
    for (let i = 1; i < depth; i++) chain = Object.create(chain) as object
    Object.setPrototypeOf(error, chain)
    return readNativeStack(error)
  }

  it("trusts a name six levels deep at most", () => {
    expect(typeof nativeStackAt(5)).toBe("string")
    expect(nativeStackAt(6)).toBeUndefined()
  })

  it("reads the stack of an error whose name is undefined", () => {
    const error = Object.defineProperty(new Error("m"), "name", { value: undefined })
    expect(typeof readNativeStack(error)).toBe("string")
  })

  it("knows a DOMException timeout", () => {
    expect(domExceptionKind(new DOMException("x", "TimeoutError"))).toBe("timeout")
  })
})

const def = defineError({
  namespace: "MR",
  code: "ONE",
  category: "runtime",
  publicMessage: "Failed.",
  troubleshooting: null,
})
const maintainer = defineError({
  namespace: "MR",
  code: "TWO",
  category: "runtime",
  audience: "maintainer",
})
const loop = (extra: Record<string, unknown> = {}): Record<string, unknown> => {
  const value: Record<string, unknown> = { ...extra }
  value["self"] = value
  return value
}

describe("the thrown value of a built error", () => {
  it.each([
    [{ message: "m", name: "TypeError" }, "TypeError"],
    [{ message: "m", name: "1Abc" }, "Error"],
    [{ message: "m", name: "Abc!" }, "Error"],
  ])("names %o as %s", async (cause, thrownType) => {
    const m = await fresh()
    const [, error] = m.internalDefect(cause)
    expect(error.causes[0]?.diagnostics?.thrownType).toBe(thrownType)
  })

  it.each([
    ["E", "E"],
    ["E_1.a:b-c", "E_1.a:b-c"],
    ["!abc", undefined],
    ["abc!", undefined],
  ])("keeps the code %s as %s", async (code, kept) => {
    const m = await fresh()
    const [, error] = m.internalDefect({ code })
    expect(error.causes[0]?.diagnostics?.originalCode).toBe(kept)
  })

  it("reads no code from a function", () => {
    const thrown = Object.assign(() => undefined, { code: "E1" })
    const error = buildError(def, {}, { thrown })
    expect(error.diagnostics).toEqual({ thrownType: "function" })
  })

  it("says where a long code was cut", () => {
    const pair = guard(
      () => {
        throw { code: "ABCDEF" }
      },
      { limits: { maxStringLength: 3 } },
    )
    const error = bad<[undefined, NormalizedError]>(pair)[1]
    expect(error.diagnostics?.originalCode).toBe("ABC")
    const cut = { kind: "string-length", where: "diagnostics.originalCode" }
    expect(error.truncated).toContainEqual(cut)
    const built = buildError(def, { cause: { code: "ABCDEF" } }, { limits: { maxStringLength: 3 } })
    expect(built.truncated).toContainEqual(cut)
  })
})

describe("the small builder", () => {
  it("drops every option when the context is unusable", () => {
    const error = buildError(def, {}, { context: bad({ nope: "x" }), groups: ["app"] })
    expect(error.identity.code).toBe("MR.ONE")
    expect(error.groups).toEqual([])
  })

  it("keeps a maintainer error's values as metadata", () => {
    const fields = [{ path: ["a"], code: "required" as const }]
    expect(buildError(maintainer, { fields }).diagnostics?.metadata).toEqual({ fields })
    expect(
      buildError(maintainer, { parameters: { fields: "mine" } }).diagnostics?.metadata,
    ).toEqual({ fields: "mine" })
  })

  it("keeps no metadata that is not a record", () => {
    const error = buildError(def, { metadata: bad(["a"]) })
    expect(error.diagnostics?.metadata).toBeUndefined()
  })

  it("says that metadata was cut", () => {
    expect(buildError(def, { metadata: loop() }).truncated).toStrictEqual([
      { kind: "circular", where: "diagnostics.metadata" },
    ])
  })

  it.each(["developerMessage", "developerFix"] as const)("fills %s", (key) => {
    const templated = defineError(
      bad({
        namespace: "MR",
        code: "TPL",
        category: "runtime",
        publicMessage: "Failed.",
        troubleshooting: null,
        [key]: "Item {item}.",
      }),
    )
    const error = buildError(templated, { parameters: { item: "hat" } })
    expect(error.diagnostics?.[key === "developerFix" ? "fix" : "message"]).toBe("Item hat.")
  })

  it("fills a fix given for one occurrence", () => {
    const error = buildError(def, { parameters: { item: "hat" }, fix: "Buy {item}." })
    expect(error.diagnostics?.fix).toBe("Buy hat.")
  })

  it("does not read parameters when no template needs them", () => {
    expect(buildError(def, { parameters: loop() })).not.toHaveProperty("truncated")
  })

  it("names the parameters in records and applies path rules to them", () => {
    const redaction = createRedactionPolicy({ paths: ["diagnostics.parameters.acct"] })
    const error = buildError(
      def,
      { parameters: loop({ acct: "plain" }), fix: "Use {acct}." },
      { redaction },
    )
    expect(error.diagnostics?.fix).toBe("Use [REDACTED].")
    expect(error.truncated).toStrictEqual([{ kind: "circular", where: "diagnostics.parameters" }])
  })

  it("says where a long code from elsewhere was cut", () => {
    const error = buildError(def, {}, { originalCode: "ABCDEF", limits: { maxStringLength: 3 } })
    expect(error.diagnostics?.originalCode).toBe("ABC")
    expect(error.truncated).toContainEqual({
      kind: "string-length",
      where: "diagnostics.originalCode",
    })
  })

  it("reads a developer's template as authored text", () => {
    const error = buildError(def, { fix: "Write to dev@example.com." })
    expect(error.diagnostics?.fix).toBe("Write to dev@example.com.")
  })
})

describe("public form of a tryCatch error when the caller's rules fail", () => {
  const rules = (throwsOn: (text: string) => boolean) => ({
    ...createRedactionPolicy(),
    findValues: (text: string): readonly (readonly [number, number])[] => {
      if (throwsOn(text)) throw new Error("rule")
      const at = text.indexOf("TOPSECRET")
      return at === -1 ? [] : [[at, at + 9]]
    },
  })
  const old = defineError({
    namespace: "MR",
    code: "OLD",
    category: "runtime",
    publicMessage: "Item {item}.",
    troubleshooting: null,
    parameters: { item: { type: "text", reason: "A product name." } },
    deprecated: { since: "TOPSECRET" },
  })
  const work = (): never => {
    throw old.create({
      parameters: { item: "hat" },
      fields: [{ path: ["a"], code: "required" }],
      cause: new Error("inner"),
    })
  }

  it("publishes no values or causes when the rules fail on everything", () => {
    const [, error] = tryCatch(work, {
      definitions: [old],
      serialize: { redaction: rules(() => true) },
    }) as [undefined, NormalizedError]
    expect(error.public).not.toHaveProperty("parameters")
    expect(error.public).not.toHaveProperty("fields")
    expect(error.causes).toEqual([])
  })

  it("publishes no aggregate when the rules fail on everything", () => {
    const [, error] = tryCatch(
      () => {
        throw { message: "m", errors: [old.create()] }
      },
      { definitions: [old], serialize: { redaction: rules(() => true) } },
    ) as [undefined, NormalizedError]
    expect(error).not.toHaveProperty("aggregate")
  })

  it("applies the rules, without diagnostics or limits, to what is left", () => {
    const [, error] = tryCatch(work, {
      definitions: [old],
      context: { feature: "marker" },
      serialize: {
        diagnostics: true,
        limits: { maxCauseDepth: -1 },
        redaction: rules((text) => text === "marker"),
      },
    }) as [undefined, NormalizedError]
    expect(error.deprecated).toEqual({ since: "[REDACTED]" })
    expect(error).not.toHaveProperty("diagnostics")
    expect(error).not.toHaveProperty("context")
  })
})

describe("marks, registries and small guards", () => {
  it("marks built and created errors with the shared symbols", async () => {
    const m = await fresh()
    const made = m.coreErrors.TIMEOUT.create()
    expect(Reflect.getOwnPropertyDescriptor(made, Symbol.for("error-cap.created"))?.value).toBe(
      true,
    )
    const registry = m.createParserRegistry()
    const brand = Reflect.getOwnPropertyDescriptor(
      registry,
      Symbol.for("error-cap.parser-registry"),
    )
    expect(brand).toMatchObject({ value: true, enumerable: false })
  })

  it("takes only an object for an error, a created error or a registry", async () => {
    const built = await import("../src/built/index.js")
    const parsers = await import("../src/parsers/index.js")
    const fn = Object.assign(() => undefined, {
      identity: { code: "A.B" },
      public: { message: "m" },
      causes: [],
      snapshot: () => [],
      [Symbol.for("error-cap.created")]: true,
      [Symbol.for("error-cap.parser-registry")]: true,
    })
    expect(built.isNormalizedError(fn)).toBe(false)
    expect(built.isCreatedError(fn)).toBe(false)
    expect(parsers.isParserRegistry(fn)).toBe(false)
  })

  it("answers false for a value that cannot be inspected", async () => {
    const built = await import("../src/built/index.js")
    const parsers = await import("../src/parsers/index.js")
    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    expect(built.isCreatedError(proxy)).toBe(false)
    expect(parsers.isParserRegistry(proxy)).toBe(false)
  })

  it("puts a code on the error for an incomplete parser", async () => {
    const m = await fresh()
    expect(() => m.createParserRegistry([bad({ id: "a", priority: 1 })])).toThrow(
      expect.objectContaining({ code: "CORE.INVALID_INPUT" }) as Error,
    )
  })

  it("answers false for no error and for a function that carries a code", async () => {
    const m = await fresh()
    expect(m.isError(undefined, def)).toBe(false)
    expect(m.isAnyError(undefined, bad(null))).toBe(false)
    expect(
      m.hasCode(
        Object.assign(() => undefined, { code: "MR.ONE" }),
        def,
      ),
    ).toBe(false)
  })

  it("says what a cancellation parser needs when given null", async () => {
    const m = await fresh()
    expect(() => m.createCancellationParser(bad(null))).toThrow(
      "createCancellationParser needs options",
    )
  })

  it("filters stored errors by level", async () => {
    const m = await fresh()
    const store = m.createErrorStore()
    store.onNormalized(m.normalizeError(new Error("boom")))
    expect(store.entries({ minLevel: "error" })).toHaveLength(1)
    expect(store.entries({ minLevel: "fatal" })).toHaveLength(0)
  })
})

describe("the bounded property reader", () => {
  const limits = (max: number) =>
    newPass(resolveLimits({ maxInspectedProperties: max }), createRedactionPolicy())

  it("records nothing when the keys exactly fill what is left, and counts them", () => {
    const pass = limits(3)
    const c = new Collector()
    const out = readOwnData({ a: 1, [Symbol("s")]: 2, b: 3, c: 4 }, pass, c)
    expect([...out.keys()]).toEqual(["a", "b", "c"])
    expect(c.records).toStrictEqual([])
    expect(pass.props).toBe(0)
  })

  it("leaves what is left when fewer keys are read", () => {
    const pass = limits(5)
    readOwnData({ a: 1, b: 2 }, pass, new Collector())
    expect(pass.props).toBe(3)
  })

  it("asks the typed array length getter only about views", async () => {
    const read = Reflect.getOwnPropertyDescriptor
    const prototype = Reflect.getPrototypeOf(Uint8Array.prototype) as object
    const real = read(prototype, "length")?.get as () => number
    const asked: unknown[] = []
    const spy = vi.spyOn(Reflect, "getOwnPropertyDescriptor").mockImplementation((target, key) =>
      target === prototype && key === "length"
        ? {
            configurable: true,
            get: function (this: unknown): number {
              asked.push(this)
              return real.call(this)
            },
          }
        : read(target, key),
    )
    vi.resetModules()
    const safe = await import("../src/safe/index.js")
    spy.mockRestore()
    expect(safe.readLength({ length: 4 })).toBeUndefined()
    expect(safe.readLength("four")).toBeUndefined()
    expect(asked).toEqual([])
    const bytes = new Uint8Array(2)
    expect(safe.readLength(bytes)).toBe(2)
    expect(asked).toEqual([bytes])
    expect(safe.readLength(new DataView(new ArrayBuffer(2)))).toBeUndefined()
  })
})

describe("what the guarded calls hand on", () => {
  it("names the time limit and the missing feature in the metadata", async () => {
    const timed = bad<[unknown, NormalizedError]>(await soon(guard(() => never, { timeoutMs: 5 })))
    expect({ ...timed[1].diagnostics?.metadata }).toEqual({ timeoutMs: 5 })
    vi.stubGlobal("setTimeout", undefined)
    const none = bad<[unknown, NormalizedError]>(await soon(guard(() => never, { timeoutMs: 5 })))
    expect({ ...none[1].diagnostics?.metadata }).toEqual({ feature: "setTimeout" })
  })

  it("gives onError of fail the error, with the options as this", async () => {
    const { fail } = await fresh()
    const seen: unknown[] = []
    const options = {
      onError(this: unknown, error: NormalizedError): void {
        seen.push(this, error)
      },
    }
    const [, error] = fail(def, {}, options)
    expect(seen).toEqual([options, error])
  })

  it("calls the cause reader only for a cause", async () => {
    const { fail } = await fresh()
    const read = vi.fn((): NormalizedError => fail(def)[1])
    const [, without] = fail(def, {}, { normalizeCause: read })
    expect(read).not.toHaveBeenCalled()
    expect(without.causes).toEqual([])
    const [, kept] = fail(def, { cause: "raw" }, { normalizeCause: bad("no function") })
    expect(kept.causes[0]?.diagnostics?.thrownType).toBe("string")
  })

  it("keeps no code that is not text or a number", () => {
    const error = buildError(def, {}, { thrown: { code: true } })
    expect(error.diagnostics).toEqual({ thrownType: "object" })
    expect(buildError(def, {}, { thrown: { code: 7 } }).diagnostics?.originalCode).toBe("7")
  })

  it("makes its own controller where there is no AbortController", async () => {
    vi.stubGlobal("AbortController", undefined)
    const fired = vi.fn()
    await soon(
      runWork(
        ({ signal }: { signal: AbortSignalLike }) => {
          signal.addEventListener("abort", fired)
          return never
        },
        true,
        true,
        undefined,
        5,
        outcomes,
      ),
    )
    expect(fired).toHaveBeenCalledTimes(1)
  })
})

describe("an argument a guarded call cannot use", () => {
  it("is reported with the caller's groups", () => {
    const pair = bad<[undefined, NormalizedError]>(guard(bad(5), { groups: ["app"] }))
    return soon(pair).then((out) => {
      expect(bad<[undefined, NormalizedError]>(out)[1].groups).toContain("app")
    })
  })
})

describe("the platform's own classes", () => {
  it("hands work a real AbortSignal where there is one", () => {
    const seen: unknown[] = []
    runWork(
      ({ signal }: { signal: AbortSignalLike }) => seen.push(signal),
      true,
      false,
      undefined,
      undefined,
      outcomes,
    )
    expect(seen[0]).toBeInstanceOf(AbortSignal)
  })

  it("knows only an abort and a timeout among DOMExceptions", () => {
    expect(domExceptionKind(new DOMException("x", "AbortError"))).toBe("cancelled")
    expect(domExceptionKind(new DOMException("x", "DataError"))).toBeUndefined()
    expect(domExceptionKind(undefined)).toBeUndefined()
  })
})
