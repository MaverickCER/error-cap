import { describe, expect, it } from "vitest"
import {
  all,
  createRedactionPolicy,
  defineError,
  fail,
  hasCode,
  internalDefect,
  invalidInput,
  isAnyError,
  isBuiltError,
  isNormalizedError,
  match,
  ok,
  toOtelAttributes,
  type NormalizedError,
} from "../src/index.js"
import { CREATED, isCreatedError, keepMark, markBuilt } from "../src/built/index.js"
import { fillPlaceholders, placeholderNames } from "../src/fill/index.js"

const Aliased = defineError({
  namespace: "MUTS",
  code: "ALIASED",
  category: "unknown",
  publicMessage: "Aliased {name}.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
  alias: "OLD_ALIAS",
})
const Plain = defineError({
  namespace: "MUTS",
  code: "PLAIN",
  category: "unknown",
  publicMessage: "Plain.",
  troubleshooting: null,
})

describe("filling placeholders", () => {
  it("writes strings, finite numbers and booleans, and nothing else", () => {
    expect(fillPlaceholders("{a} {b} {c} {d}", { a: "s", b: 1.5, c: true, d: false })).toBe(
      "s 1.5 true false",
    )
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      null,
      1n,
      {},
      [],
    ]) {
      expect(fillPlaceholders("[{a}]", { a: bad })).toBe("[...]")
    }
    expect(fillPlaceholders("{a}", { a: -0 })).toBe("0")
  })

  it("takes the first record with a usable value, from own keys only", () => {
    expect(fillPlaceholders("{a}", { a: {} }, { a: "second" })).toBe("second")
    expect(fillPlaceholders("{a}", undefined, { a: "x" })).toBe("x")
    expect(fillPlaceholders("{a}", Object.create({ a: "inherited" }))).toBe("...")
    expect(fillPlaceholders("{toString}", {})).toBe("...")
  })

  it("replaces control characters and line breaks, and nothing else", () => {
    expect(fillPlaceholders("{a}", { a: "x\r\ny\tz\u0000\u007f\u0085  w" })).toBe("x  y z     w")
    expect(fillPlaceholders("{a}", { a: "plain text é" })).toBe("plain text é")
  })

  it("reads the name grammar: a letter, then letters, digits and underscores", () => {
    const record = { a: "A", ab: "AB", a1: "A1", a_b: "AB_", Z9: "Z" }
    expect(fillPlaceholders("{a}{ab}{a1}{a_b}{Z9}", record)).toBe("AABA1AB_Z")
    expect(fillPlaceholders("{$a}", record)).toBe("A")
    expect(fillPlaceholders("{1a} {a-b} {a b} {} {$} {$1}", { "1a": "x", "a-b": "x" })).toBe(
      "{1a} {a-b} {a b} {} {$} {$1}",
    )
    expect(placeholderNames("{ab} {$cd} {1x} {a.b}")).toEqual(["ab", "cd"])
  })
})

describe("naming a code", () => {
  it("matches identity.code, a plain code and the alias, and nothing else", () => {
    expect(hasCode({ identity: { code: "MUTS.ALIASED" } }, Aliased)).toBe(true)
    expect(hasCode({ code: "MUTS.ALIASED" }, Aliased)).toBe(true)
    expect(hasCode({ code: "OLD_ALIAS" }, Aliased)).toBe(true)
    expect(hasCode({ identity: { code: "OLD_ALIAS" } }, Aliased)).toBe(true)
    expect(hasCode({ code: "OTHER" }, Aliased)).toBe(false)
    expect(hasCode({ code: "OLD_ALIAS" }, Plain)).toBe(false)
    expect(hasCode({}, Plain)).toBe(false)
    expect(hasCode({}, Aliased)).toBe(false)
    expect(hasCode({ identity: {}, code: "MUTS.PLAIN" }, Plain)).toBe(false)
    expect(hasCode({ identity: null, code: "MUTS.PLAIN" }, Plain)).toBe(true)
    expect(hasCode({ identity: "MUTS.PLAIN", code: "MUTS.PLAIN" }, Plain)).toBe(true)
  })

  it("is false for anything that is not an object, and when a read throws", () => {
    for (const value of [null, undefined, 1, "MUTS.PLAIN", true])
      expect(hasCode(value, Plain)).toBe(false)
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("no")
        },
      },
    )
    expect(hasCode(hostile, Plain)).toBe(false)
  })

  it("finds an error among definitions", () => {
    const [, error] = fail(Plain)
    expect(isAnyError(error, [Aliased, Plain])).toBe(true)
    expect(isAnyError(error, [Aliased])).toBe(false)
    expect(isAnyError(undefined, [Plain])).toBe(false)
    expect(isAnyError(error, [])).toBe(false)
  })
})

describe("the built mark", () => {
  it("is carried by the registry symbol, and a shaped value without it is not built", () => {
    const [, error] = fail(Plain)
    expect(isBuiltError(error)).toBe(true)
    const copy = { ...error } as NormalizedError
    expect(isNormalizedError(copy)).toBe(true)
    expect(isBuiltError(copy)).toBe(false)
    const marked = Object.defineProperty({ ...error }, Symbol.for("error-cap.built"), {
      value: true,
    })
    expect(isBuiltError(marked)).toBe(true)
    const wrongMark = Object.defineProperty({ ...error }, Symbol.for(""), { value: true })
    expect(isBuiltError(wrongMark)).toBe(false)
    expect(Object.keys(markBuilt({ a: 1 }))).toEqual(["a"])
  })

  it("is false, never a throw, for values that cannot be read", () => {
    for (const value of [null, undefined, 1, "x"]) {
      expect(isNormalizedError(value)).toBe(false)
      expect(isBuiltError(value)).toBe(false)
    }
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("no")
        },
      },
    )
    expect(isNormalizedError(hostile)).toBe(false)
    expect(isBuiltError(hostile)).toBe(false)
    expect(isCreatedError(hostile)).toBe(false)
    const [, error] = fail(Plain)
    const trap = new Proxy(error, {
      getOwnPropertyDescriptor(t, k) {
        if (typeof k === "symbol") throw new Error("no")
        return Reflect.getOwnPropertyDescriptor(t, k)
      },
    })
    expect(isBuiltError(trap)).toBe(false)
  })

  it("marks a value as created under the registry symbol, as an own property only", () => {
    expect(CREATED).toBe(Symbol.for("error-cap.created"))
    expect(isCreatedError(Plain.create())).toBe(true)
    expect(
      isCreatedError(Object.defineProperty({}, Symbol.for("error-cap.created"), { value: true })),
    ).toBe(true)
    expect(isCreatedError(Object.create(Plain.create()))).toBe(false)
    expect(isCreatedError({})).toBe(false)
    expect(isCreatedError(null)).toBe(false)
    expect(isCreatedError("x")).toBe(false)
    expect(isCreatedError(Object.defineProperty({}, CREATED, { value: "yes" }))).toBe(false)
  })

  it("keeps the mark on a copy of a built error only", () => {
    const [, error] = fail(Plain)
    expect(isBuiltError(keepMark(error, { ...error }))).toBe(true)
    const unbuilt = { ...error } as NormalizedError
    const copy = keepMark(unbuilt, { ...unbuilt })
    expect(isBuiltError(copy)).toBe(false)
    expect(Object.isFrozen(copy)).toBe(true)
  })
})

describe("OpenTelemetry attributes", () => {
  it("adds only what the error holds", () => {
    const [, error] = fail(Plain)
    expect(toOtelAttributes(error, { exception: true })).toEqual({ "error.type": "MUTS.PLAIN" })
    expect(Object.keys(toOtelAttributes(error, { exception: true }))).toEqual(["error.type"])
    const Dev = defineError({
      namespace: "MUTS",
      code: "DEV",
      category: "unknown",
      publicMessage: "Dev.",
      troubleshooting: null,
      developerMessage: "dev text",
    })
    const [, withText] = fail(Dev)
    expect(toOtelAttributes(withText, { exception: true })).toEqual({
      "error.type": "MUTS.DEV",
      "exception.message": "dev text",
    })
    expect(toOtelAttributes(withText)).toEqual({ "error.type": "MUTS.DEV" })
    expect(toOtelAttributes(withText, { exception: false })).toEqual({ "error.type": "MUTS.DEV" })
  })
})

describe("fail", () => {
  it("passes the options to the built error", () => {
    const [, error] = fail(
      Plain,
      { metadata: { token: "abcdef" } },
      {
        context: { requestId: "r1" },
        groups: ["gq"],
        redaction: createRedactionPolicy({ patterns: [/abc/] }),
        limits: { maxMetadataEntries: 1 },
      },
    )
    expect(error?.context).toEqual({ requestId: "r1" })
    expect(error?.groups).toEqual(["gq"])
    expect(error?.diagnostics?.metadata).toEqual({ token: "[REDACTED]" })
    const [, none] = fail(Plain, { metadata: { a: 1 } })
    expect(none).not.toHaveProperty("context")
    expect(none?.groups).toEqual([])
    const [, off] = fail(Plain, { metadata: { a: 1 } }, { diagnostics: "off" })
    expect(off).not.toHaveProperty("diagnostics")
    const [, limited] = fail(
      Plain,
      { metadata: { a: 1, b: 2, c: 3 } },
      { limits: { maxMetadataEntries: 1 } },
    )
    expect(Object.keys(limited?.diagnostics?.metadata ?? {})).toHaveLength(1)
  })

  it("reads the cause with the caller's reader, and keeps the raw cause when it cannot", () => {
    const [, known] = fail(Plain)
    const [, viaReader] = fail(
      Aliased,
      { cause: new Error("raw") },
      { normalizeCause: () => known },
    )
    expect(viaReader?.causes[0]).toBe(known)
    const notAnError = fail(
      Aliased,
      { cause: new TypeError("raw") },
      { normalizeCause: () => ({ not: "an error" }) as never },
    )[1]
    expect(notAnError?.causes[0]?.diagnostics?.thrownType).toBe("TypeError")
    const thrower = fail(
      Aliased,
      { cause: new RangeError("raw") },
      {
        normalizeCause: () => {
          throw new Error("no")
        },
      },
    )[1]
    expect(thrower?.causes[0]?.diagnostics?.thrownType).toBe("RangeError")
    const given: unknown[] = []
    const reader = (thrown: unknown) => {
      given.push(thrown)
      return known
    }
    fail(Plain, undefined, { normalizeCause: reader })
    fail(Plain, {}, { normalizeCause: reader })
    fail(Plain, { cause: undefined }, { normalizeCause: reader })
    expect(given).toEqual([])
    const cause = new Error("c")
    fail(Plain, { cause }, { normalizeCause: reader })
    expect(given).toEqual([cause])
    const [, notCalled] = fail(
      Plain,
      { cause: new SyntaxError("s") },
      { normalizeCause: "no" as never },
    )
    expect(notCalled?.causes[0]?.diagnostics?.thrownType).toBe("SyntaxError")
  })

  it("calls onError with the error", () => {
    const seen: NormalizedError[] = []
    const [, error] = fail(Plain, undefined, { onError: (e) => seen.push(e) })
    expect(seen).toEqual([error])
    expect(() =>
      fail(Plain, undefined, {
        onError: () => {
          throw new Error("no")
        },
      }),
    ).not.toThrow()
  })
})

describe("result helpers", () => {
  it("names what was wrong with input", () => {
    const [, error] = invalidInput("limit", "a positive integer", { groups: ["gz"] })
    expect(error?.diagnostics?.metadata).toEqual({
      parameter: "limit",
      expected: "a positive integer",
    })
    expect(error?.diagnostics?.fix).toBe('Pass a positive integer as "limit".')
    expect(error?.groups).toContain("gz")
    const [, defect] = internalDefect(new TypeError("x"), { groups: ["gw"] })
    expect(defect?.causes[0]?.diagnostics?.thrownType).toBe("TypeError")
    expect(defect?.groups).toContain("gw")
    expect(internalDefect()[1]?.causes).toEqual([])
  })

  it("says what all and match expected", () => {
    const notList = all(5 as never)
    expect(notList[1]?.diagnostics?.metadata).toEqual({
      parameter: "results",
      expected: "a list of result pairs",
    })
    const notPair = all([ok(1), "x" as never])
    expect(notPair[1]?.diagnostics?.metadata).toEqual({
      parameter: "results",
      expected: "a list of result pairs",
    })
    const notResult = match("x" as never, { ok: () => 1, err: () => 2 })
    expect(notResult[1]?.diagnostics?.metadata).toEqual({
      parameter: "result",
      expected: "a result pair",
    })
  })
})
