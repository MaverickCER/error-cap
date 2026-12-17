import { describe, expect, it } from "vitest"
import {
  isBuiltError,
  isNormalizedError,
  normalizeError,
  toClientError,
  toLogProperties,
} from "../src/index.js"

/** A small seeded generator, so a failure repeats. */
function prng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SECRET = "sk_live_" + "Zq8" + "Xv2Lm9Pd4Rt7Ws1Yb6Nc"

interface Counter {
  hits: number
}

/** Every way of hiding code in a value: accessors, conversions, toJSON and then. */
function codeTrap(counter: Counter): Record<string, unknown> {
  const hit = (): string => {
    counter.hits++
    return "trap"
  }
  return {
    [Symbol.toPrimitive]: hit,
    toString: hit,
    valueOf: hit,
    toJSON: hit,
    then: hit,
    get name() {
      return hit()
    },
    get message() {
      return hit()
    },
    get code() {
      return hit()
    },
    get cause() {
      return hit()
    },
    get stack() {
      return hit()
    },
    get identity() {
      return hit()
    },
    get public() {
      return hit()
    },
  }
}

type Make = (rand: () => number, counter: Counter, depth: number) => unknown

const makers: readonly Make[] = [
  () => null,
  () => undefined,
  () => 42,
  () => 10n,
  () => Symbol("s"),
  () => "text " + SECRET,
  () => () => 1,
  (_r, c) => codeTrap(c),
  (_r, c) => Object.assign(new Error("e " + SECRET), { extra: codeTrap(c) }),
  (_r, c) => {
    const e = new Error("outer", { cause: codeTrap(c) })
    return e
  },
  (_r, c) => new AggregateError([codeTrap(c), new Error("child")], "agg"),
  (_r, c) => {
    const e = new Error("with data props")
    Object.defineProperty(e, "name", { value: codeTrap(c), configurable: true, writable: true })
    Object.defineProperty(e, "message", { value: codeTrap(c), configurable: true, writable: true })
    return e
  },
  (_r, c) => {
    class Sub extends Error {}
    Object.defineProperty(Sub.prototype, "name", { value: codeTrap(c), configurable: true })
    return new Sub("sub")
  },
  () => {
    const cyc: Record<string, unknown> = { message: "cycle" }
    cyc["self"] = cyc
    cyc["cause"] = cyc
    return cyc
  },
  () => Object.create(null) as unknown,
  () => Object.assign(Object.create(null) as object, { message: "np", code: "X" }),
  () => new Uint8Array(200_000),
  () => new Array<number>(300_000).fill(1),
  () => new Map([[1, 2]]),
  () => new Set([1]),
  () => new DataView(new ArrayBuffer(8)),
  () => Promise.resolve(1),
  () => new WeakMap(),
  () =>
    JSON.parse(
      '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}}}',
    ) as unknown,
  () => {
    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    return proxy
  },
  () =>
    new Proxy(
      {},
      {
        get() {
          throw new Error("get trap")
        },
        ownKeys() {
          throw new Error("ownKeys trap")
        },
        getPrototypeOf() {
          throw new Error("proto trap")
        },
        has() {
          throw new Error("has trap")
        },
        getOwnPropertyDescriptor() {
          throw new Error("descriptor trap")
        },
      },
    ),
  (_r, _c, depth) => {
    let value: unknown = new Error("leaf " + SECRET)
    for (let i = 0; i < 400 + depth; i++) value = new Error("n" + i, { cause: value })
    return value
  },
  (r) => {
    const o: Record<string, unknown> = {}
    for (let i = 0; i < 3000; i++) o["k" + i] = r() < 0.5 ? SECRET : i
    return o
  },
]

function sample(rand: () => number, counter: Counter): unknown {
  const make = makers[Math.floor(rand() * makers.length)] as Make
  const value = make(rand, counter, 0)
  return rand() < 0.3 ? { error: value, message: "wrapper", cause: value } : value
}

describe("hostile values never break the readers", () => {
  it("normalizeError, isNormalizedError and isBuiltError never throw, run no user code and stay bounded", () => {
    const rand = prng(20261215)
    const counter: Counter = { hits: 0 }
    const started = performance.now()
    for (let i = 0; i < 400; i++) {
      const value = sample(rand, counter)
      const one = performance.now()
      let normalized: ReturnType<typeof normalizeError> | undefined
      expect(() => {
        normalized = normalizeError(value)
        isNormalizedError(value)
        isBuiltError(value)
        isBuiltError(normalized)
      }).not.toThrow()
      expect(performance.now() - one).toBeLessThan(2000)
      expect(counter.hits, `case ${i}`).toBe(0)
      expect(normalized?.identity.code).toMatch(/^[A-Z][A-Z0-9_]*\.[A-Z][A-Z0-9_]*$/)
    }
    expect(performance.now() - started).toBeLessThan(60_000)
  })

  it("no output path carries the secret that sat in the input", () => {
    const rand = prng(7)
    const counter: Counter = { hits: 0 }
    for (let i = 0; i < 300; i++) {
      const value = sample(rand, counter)
      const result = normalizeError(value)
      const outputs = [
        JSON.stringify(toClientError(result)),
        JSON.stringify(toLogProperties(result)),
        JSON.stringify(result),
      ]
      for (const out of outputs) expect(out, `case ${i}`).not.toContain(SECRET)
    }
  })

  it("a hostile value never changes Object.prototype", () => {
    const rand = prng(99)
    const counter: Counter = { hits: 0 }
    for (let i = 0; i < 200; i++) normalizeError(sample(rand, counter))
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined()
  })
})
