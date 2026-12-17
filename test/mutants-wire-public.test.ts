import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ParameterSpec } from "../src/index.js"

// The modules are loaded again inside each test, so module-level patterns and symbols are built while
// the test runs.
async function load() {
  vi.resetModules()
  const [core, data, safe] = await Promise.all([
    import("../src/index.js"),
    import("../src/public-data/index.js"),
    import("../src/safe/index.js"),
  ])
  const define = (parameters: Record<string, ParameterSpec>) =>
    core.defineError({
      namespace: "WIRED",
      code: "VALUE",
      category: "validation",
      publicMessage: "Bad value.",
      troubleshooting: null,
      parameters,
    })
  const newPass = () => safe.newPass(core.DEFAULT_LIMITS, core.createRedactionPolicy())
  /** What one declared parameter publishes, with the truncation records of the call. */
  const picked = (spec: ParameterSpec, value: unknown) => {
    const records = new safe.Collector()
    const result = data.pickParameters({ v: value }, define({ v: spec }), newPass(), records)
    return { value: result?.["v"], records: records.records }
  }
  return { ...core, ...data, ...safe, define, newPass, picked }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

describe("date parameters", () => {
  const date = (value: unknown) => m.picked({ type: "date" }, value).value

  it("publishes ISO 8601 dates and date times", () => {
    for (const value of [
      "2024-01-02",
      "1999-12-31",
      "2024-12-31T09:05Z",
      "2024-12-31T19:00:59.123456789+09:30",
      "2024-12-31T00:00:00.5-23:59",
      "2024-12-31T12:34:56+1930",
      "2024-12-31T12:34:56-0145",
    ])
      expect(date(value), value).toBe(value)
  })

  it("publishes nothing for text that is not such a date", () => {
    for (const value of [
      "x2024-01-02",
      "2024-01-02x",
      "24-01-02",
      "2024-1-02",
      "2024-01-2",
      "2024-12-31T23:59",
      "2024-12-31T30:00Z",
      "2024-12-31T24:00Z",
      "2024-12-31T12:60Z",
      "2024-12-31T12:00:60Z",
      "2024-12-31T12:00:00.Z",
      "2024-12-31T12:00+24:00",
      "2024-12-31T12:00+09:60",
    ])
      expect(date(value), value).toBeUndefined()
  })

  it("publishes nothing for a day or month that does not exist", () => {
    for (const value of ["2024-02-30", "2024-13-05", "2024-00-05", "2023-02-29"])
      expect(date(value), value).toBeUndefined()
  })

  it("publishes nothing for a value that only converts to a date", () => {
    expect(date(["2024-01-02"])).toBeUndefined()
    expect(date({ toString: () => "2024-01-02" })).toBeUndefined()
  })
})

describe("number parameters", () => {
  const number = (value: number, bounds: { min?: number; max?: number } = {}) =>
    m.picked({ type: "number", ...bounds }, value).value

  it("needs a size below the bound when none is declared", () => {
    expect(number(-1e12)).toBeUndefined()
    expect(number(-1e13)).toBeUndefined()
    expect(number(-1e11)).toBe(-1e11)
  })

  it("includes the declared bounds themselves", () => {
    expect(number(5, { min: 5, max: 9 })).toBe(5)
    expect(number(9, { min: 5, max: 9 })).toBe(9)
    expect(number(4, { min: 5, max: 9 })).toBeUndefined()
    expect(number(10, { min: 5, max: 9 })).toBeUndefined()
  })
})

describe("text parameters", () => {
  const text = (value: string) => m.picked({ type: "text", maxLength: 5, reason: "test" }, value)
  const cutRecord = [{ kind: "string-length", where: "public.parameters" }]

  it("records nothing for a value that fits", () => {
    for (const value of ["ab", "hello", "ab" + "\u0001".repeat(8)]) {
      const result = text(value)
      expect(result.value).toBe(value.replaceAll("\u0001", ""))
      expect(result.records).toEqual([])
    }
  })

  it("records a cut for a value that does not fit", () => {
    expect(text("abcdef")).toEqual({ value: "abcde", records: cutRecord })
    expect(text("ab" + "\u0001".repeat(20))).toEqual({ value: "ab", records: cutRecord })
  })
})

describe("parameters of a maintainer definition", () => {
  it("are never published", () => {
    const definition = m.defineError({
      namespace: "WIRED",
      code: "INTERNAL",
      category: "runtime",
      audience: "maintainer",
      parameters: { v: { type: "boolean" } },
    } as never)
    expect(m.pickParameters({ v: true }, definition, m.newPass(), new m.Collector())).toBe(
      undefined,
    )
  })

  it("are read from nothing when there are none, with no record", () => {
    const records = new m.Collector()
    const definition = m.define({ v: { type: "boolean" } })
    expect(m.pickParameters(null, definition, m.newPass(), records)).toBeUndefined()
    expect(records.records).toEqual([])
  })
})

describe("field problems", () => {
  const pick = (raw: unknown) => {
    const records = new m.Collector()
    return { fields: m.pickFields(raw, m.newPass(), records), records: records.records }
  }
  const segment = (value: unknown) => pick([{ path: [value] }]).fields?.[0]?.path[0]

  it("keeps only identifier segments", () => {
    for (const value of ["a", "_a1", "Name", "a".repeat(64)]) expect(segment(value)).toBe(value)
    for (const value of ["1ab", "ab-", "-ab", "a b", "a".repeat(65)])
      expect(segment(value), value).toBe("?")
  })

  it("skips entries that are not objects without a record", () => {
    expect(pick([null, "text", 5])).toEqual({ fields: undefined, records: [] })
  })

  it("skips an entry without a path", () => {
    expect(pick([{ code: "required" }]).fields).toBeUndefined()
  })

  it("names the list in the record of a cut", () => {
    const items = Array.from({ length: 51 }, () => ({ path: ["a"] }))
    expect(pick(items).records).toEqual([
      { kind: "validation-issues", where: "public.fields", omitted: 1 },
    ])
  })

  it("names the list when a path cannot be read", () => {
    const path = new Proxy(["a"], {
      getOwnPropertyDescriptor() {
        throw new Error("no")
      },
    })
    expect(pick([{ path }]).records).toEqual([
      { kind: "inspection-failed", where: "public.fields" },
    ])
  })
})

describe("client retry and correlation id", () => {
  it("sends only a delay of zero or more", () => {
    expect(m.clientRetry({ retryable: true, retryAfterMs: -5 })).toStrictEqual({
      retryable: true,
    })
    expect(m.clientRetry({ retryable: true, retryAfterMs: 0 })).toStrictEqual({
      retryable: true,
      retryAfterMs: 0,
    })
  })

  it("is absent when nothing is left of the id", () => {
    expect(m.clientCorrelationId("")).toBeUndefined()
    expect(m.clientCorrelationId("\u0001")).toBeUndefined()
  })

  it("cuts at 128 characters and never through a surrogate pair", () => {
    const head = "a".repeat(127)
    for (const high of ["\ud800", "\udbff"])
      expect(m.clientCorrelationId(`${head}${high}\udc00`)).toBe(head)
    for (const unit of ["b", "\udc00", ""])
      expect(m.clientCorrelationId(`${head}${unit}zz`)).toBe(`${head}${unit}`)
  })

  it("leaves a text of exactly 128 characters whole", () => {
    const id = `${"a".repeat(127)}\ud800`
    expect(m.clientCorrelationId(id)).toBe(id)
  })
})

describe("the public block", () => {
  const block = () => m.markPublic({ message: "a", messageId: "b" })

  it("carries the mark other copies of the package read", () => {
    const mark = Reflect.getOwnPropertyDescriptor(block(), Symbol.for("error-cap.public"))
    expect(mark?.value).toBe(true)
  })

  it("is recognized only as a marked object", () => {
    expect(m.isLibraryPublic(block())).toBe(true)
    const marked = Object.defineProperty(() => undefined, Symbol.for("error-cap.public"), {
      value: true,
    })
    expect(m.isLibraryPublic(marked)).toBe(false)
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()
    expect(m.isLibraryPublic(revoked.proxy)).toBe(false)
  })

  it("gives a maintainer definition no fields", () => {
    const definition = m.defineError({
      namespace: "WIRED",
      code: "INTERNAL",
      category: "runtime",
      audience: "maintainer",
    })
    const data = m.definitionPublicData(definition, {
      fields: [{ path: ["a"], code: "required" }],
    })
    expect(data.fields).toBeUndefined()
  })
})
