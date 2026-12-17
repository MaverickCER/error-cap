import { describe, expect, it } from "vitest"
import { createRedactionPolicy, resolveLimits, type ResourceLimits } from "../src/index.js"
import { DEFAULT_REDACTION } from "../src/redaction/index.js"
import {
  cleanString,
  Collector,
  ignoreRejection,
  isObjectLike,
  newPass,
  readArray,
  readInheritedString,
  readLength,
  readNativeStack,
  readOwnData,
  toJsonRecord,
  type Pass,
} from "../src/safe/index.js"

const pass = (limits: Partial<ResourceLimits> = {}, policy = DEFAULT_REDACTION): Pass =>
  newPass(resolveLimits(limits), policy)
const json = (value: unknown, p: Pass = pass(), c = new Collector()) =>
  toJsonRecord(value, p, c, "v", "r")

/** An array proxy that reports `length` as the given value. */
function lying(length: unknown): unknown[] {
  return new Proxy([1, 2, 3], {
    getOwnPropertyDescriptor: (target, key) =>
      key === "length"
        ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key),
  })
}
const trapped: ProxyHandler<object> = {
  getOwnPropertyDescriptor: () => {
    throw new Error("no")
  },
}

describe("Collector", () => {
  it("records one entry per kind and place", () => {
    const c = new Collector()
    c.add("circular")
    c.add("circular")
    c.add("circular", "")
    expect(c.records).toStrictEqual([{ kind: "circular" }])
  })

  it("keeps only a positive safe integer as the count", () => {
    const c = new Collector()
    c.add("unsafe-key", "a")
    c.add("unsafe-key", "b", 0)
    c.add("unsafe-key", "c", 1)
    c.add("unsafe-key", "d", 1.5)
    expect(c.records).toStrictEqual([
      { kind: "unsafe-key", where: "a" },
      { kind: "unsafe-key", where: "b" },
      { kind: "unsafe-key", where: "c", omitted: 1 },
      { kind: "unsafe-key", where: "d" },
    ])
  })
})

describe("readers", () => {
  it("counts functions as objects", () => {
    expect(isObjectLike(() => 1)).toBe(true)
    expect(isObjectLike({})).toBe(true)
    expect(isObjectLike(null)).toBe(false)
    expect(isObjectLike("a")).toBe(false)
  })

  it("stops at the property budget and says how many keys were left", () => {
    const c = new Collector()
    const p = pass({ maxInspectedProperties: 1 })
    expect([...readOwnData({ a: 1, b: 2, c: 3 }, p, c)]).toStrictEqual([["a", 1]])
    expect(c.records).toStrictEqual([{ kind: "property-limit", omitted: 2 }])
  })

  it("leaves accessors out", () => {
    const c = new Collector()
    const value = Object.defineProperty({ a: 1 }, "b", { get: () => 2, enumerable: true })
    expect([...readOwnData(value, pass(), c)]).toStrictEqual([["a", 1]])
    expect(c.records).toStrictEqual([])
  })

  it("skips a listed key that does not exist", () => {
    const c = new Collector()
    const ghost = new Proxy({}, { ownKeys: () => ["ghost"] })
    expect(readOwnData(ghost, pass(), c).size).toBe(0)
    expect(c.records).toStrictEqual([])
  })

  it("records a property that cannot be inspected, and keys that cannot be listed", () => {
    const c = new Collector()
    expect(readOwnData(new Proxy({ a: 1 }, trapped), pass(), c).size).toBe(0)
    expect(c.records).toStrictEqual([{ kind: "inspection-failed" }])
    const listing = new Collector()
    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    expect(readOwnData(proxy, pass(), listing).size).toBe(0)
    expect(listing.records).toStrictEqual([{ kind: "inspection-failed" }])
  })

  it("reads a length only when it is a number", () => {
    expect(readLength([1, 2])).toBe(2)
    expect(readLength(lying(1))).toBe(1)
    expect(readLength(lying("2"))).toBeUndefined()
    expect(readLength("ab")).toBeUndefined()
    const c = new Collector()
    expect(readArray(lying("2"), 5, pass(), c, "l")).toStrictEqual([])
    expect(readArray(lying(2), 5, pass(), c, "l")).toStrictEqual([1, 2])
    expect(readArray([1, 2, 3], 5, pass({ maxInspectedProperties: 100 }), c, "l")).toStrictEqual([
      1, 2, 3,
    ])
    expect(c.records).toStrictEqual([])
  })

  it("never passes arguments to a native-looking stack getter", () => {
    const count = function (...args: unknown[]): string {
      return `got ${args.length}`
    }.bind(null)
    expect(readNativeStack(Object.defineProperty({}, "stack", { get: count }))).toBe("got 0")
  })

  it("reads inherited text through six levels only", () => {
    let chain: object = { name: "Base" }
    for (let i = 0; i < 5; i++) chain = Object.create(chain) as object
    expect(readInheritedString(chain, "name")).toBe("Base")
    expect(readInheritedString(Object.create(chain) as object, "name")).toBeUndefined()
  })
})

describe("cleanString", () => {
  const run = (value: string, p: Pass, where = "v") => {
    const c = new Collector()
    return { text: cleanString(value, p, c, where), records: c.records }
  }

  it("leaves a string of exactly the maximum length alone", () => {
    const out = run("abc", pass({ maxStringLength: 3 }))
    expect(out).toStrictEqual({ text: "abc", records: [] })
  })

  it.each<[string, string]>([
    ["\ud800", "ab"],
    ["\udbff", "ab"],
    ["\udc00", "ab\udc00"],
    ["퟿", "ab퟿"],
    ["", "ab"],
  ])("never ends on half a pair, case %#", (unit, text) => {
    expect(run(`ab${unit}cd`, pass({ maxStringLength: 3 }))).toStrictEqual({
      text,
      records: [{ kind: "string-length", where: "v" }],
    })
  })

  it("searches at most 65,536 characters of a string, whatever the maximum length", () => {
    const limits = { maxStringLength: 100_000 }
    expect(run("-".repeat(65_536), pass(limits)).records).toStrictEqual([])
    expect(run("-".repeat(65_537), pass(limits)).records).toContainEqual({
      kind: "incomplete-scan",
      where: "v",
    })
  })

  it("searches and charges only the window of a long string", () => {
    const p = pass()
    p.scan.other = 3000
    run("-".repeat(5000), p)
    expect(p.scan.other).toBe(0)
  })

  it("records a cut even when the searched text is short", () => {
    const p = pass()
    p.scan.diagnostics = 2000
    expect(run("-".repeat(3000), p, "diagnostics.x")).toStrictEqual({
      text: "-".repeat(976),
      records: [
        { kind: "incomplete-scan", where: "diagnostics.x" },
        { kind: "string-length", where: "diagnostics.x" },
      ],
    })
  })
})

describe("toJsonRecord", () => {
  it("returns undefined for anything that is not a record", () => {
    const c = new Collector()
    const p = pass()
    for (const value of ["x", 1, null, undefined, true, () => 1, [1]])
      expect(json(value, p, c)).toBeUndefined()
    expect(p.scan.other).toBe(pass().scan.other)
    expect(c.records).toStrictEqual([])
  })

  it("converts each kind of value and drops functions and undefined", () => {
    const c = new Collector()
    const out = json(
      { big: 10n, sym: Symbol("s"), gone: undefined, fn: () => 1, nil: null, list: [undefined] },
      pass(),
      c,
    )
    expect(Object.keys(out ?? {})).toStrictEqual(["big", "sym", "nil", "list"])
    expect(out).toEqual({ big: "10", sym: "Symbol(s)", nil: null, list: [null] })
    expect(c.records).toStrictEqual([])
  })

  it.each(["__proto__", "constructor", "prototype"])("drops an unsafe key, case %#", (key) => {
    const c = new Collector()
    const out = json(JSON.parse(`{"${key}":1,"ok":2}`), pass(), c)
    expect(Object.keys(out ?? {})).toStrictEqual(["ok"])
    expect(c.records).toStrictEqual([{ kind: "unsafe-key", where: "v" }])
  })

  it("marks a repeat of an outer object as circular, but not a repeat beside it", () => {
    const shared = { n: 1 }
    const self: Record<string, unknown> = { a: shared, b: shared }
    self["me"] = self
    const c = new Collector()
    expect(json(self, pass(), c)).toEqual({ a: { n: 1 }, b: { n: 1 }, me: "[Circular]" })
    expect(c.records).toStrictEqual([{ kind: "circular", where: "v" }])
  })

  it("cuts at the depth limit", () => {
    const c = new Collector()
    const out = json({ a: { b: { c: 1 } } }, pass({ maxTraversalDepth: 2 }), c)
    expect(out).toEqual({ a: { b: "[MaxDepth]" } })
    expect(c.records).toStrictEqual([{ kind: "traversal-depth", where: "v" }])
  })

  it("applies a path rule inside a list", () => {
    const policy = createRedactionPolicy({ paths: ["r.list.0.name"] })
    const out = json({ list: [{ name: "a" }, { name: "b" }] }, pass({}, policy))
    expect(out).toEqual({ list: [{ name: "[REDACTED]" }, { name: "b" }] })
  })

  it("numbers keys that redact to the same text", () => {
    const address = (user: string): string => [user, "example.test"].join("@")
    const out = json({ [address("a")]: 1, [address("b")]: 2, [address("c")]: 3 })
    expect(Object.entries(out ?? {})).toStrictEqual([
      ["[REDACTED]", 1],
      ["[REDACTED] 2", 2],
      ["[REDACTED] 3", 3],
    ])
  })

  it("makes records that cannot be changed", () => {
    const out = json({ a: 1 }) ?? {}
    expect(Object.getOwnPropertyDescriptor(out, "a")).toStrictEqual({
      value: 1,
      writable: false,
      enumerable: true,
      configurable: false,
    })
  })
})

describe("ignoreRejection", () => {
  it("handles a thenable with a second callback that does nothing", () => {
    const calls: unknown[][] = []
    const thenable = {
      then(...args: unknown[]): void {
        calls.push([this, ...args])
      },
    }
    ignoreRejection(thenable)
    expect(calls).toStrictEqual([[thenable, undefined, expect.any(Function)]])
  })

  it.each([null, undefined, 1, { then: 1 }, {}])("does nothing, case %#", (value) => {
    expect(() => ignoreRejection(value)).not.toThrow()
  })
})
