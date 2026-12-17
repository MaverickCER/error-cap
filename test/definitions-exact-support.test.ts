import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ErrorParser } from "../src/parsers/index.js"

// Modules are loaded inside each test, so module-level constants are evaluated while a test runs.
let types: typeof import("../src/types/index.js")
let limits: typeof import("../src/limits/index.js")
let parsers: typeof import("../src/parsers/index.js")
let codes: typeof import("../src/codes/index.js")

beforeEach(async () => {
  vi.resetModules()
  types = await import("../src/types/index.js")
  limits = await import("../src/limits/index.js")
  parsers = await import("../src/parsers/index.js")
  codes = await import("../src/codes/index.js")
})

const exactly = (message: string) =>
  new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)

describe("vocabularies", () => {
  it("lists actions and levels", () => {
    expect(types.TROUBLESHOOTING_ACTIONS).toEqual([
      "retry",
      "retry-later",
      "wait",
      "fix-input",
      "check-connection",
      "sign-in",
      "use-another-method",
      "contact-support",
    ])
    expect(types.ERROR_LEVELS).toEqual(["trace", "debug", "info", "warning", "error", "fatal"])
  })

  it("lists truncation kinds", () => {
    expect([...limits.TRUNCATION_KINDS]).toEqual([
      "cause-depth",
      "circular",
      "aggregate-count",
      "error-count",
      "string-length",
      "incomplete-scan",
      "metadata-entries",
      "property-limit",
      "traversal-depth",
      "inspection-failed",
      "parser-failed",
      "parser-limit",
      "redaction-failed",
      "unsafe-key",
      "validation-issues",
      "output-size",
    ])
  })
})

describe("limits", () => {
  const defaults = {
    maxCauseDepth: 5,
    maxAggregateErrors: 50,
    maxErrorNodes: 200,
    maxTraversalDepth: 6,
    maxInspectedProperties: 10_000,
    maxStringLength: 2000,
    maxMetadataEntries: 50,
    maxSerializedBytes: 65_536,
    maxValidationIssues: 50,
    maxParserExecutions: 64,
  }

  it("merges over the defaults", () => {
    expect(limits.resolveLimits()).toEqual(defaults)
    const merged = limits.resolveLimits({ maxCauseDepth: 1, maxErrorNodes: undefined } as object)
    expect(merged).toEqual({ ...defaults, maxCauseDepth: 1 })
    expect(Object.isFrozen(merged)).toBe(true)
  })

  it("rejects unknown keys and bad values", () => {
    expect(() => limits.resolveLimits({ nope: 1 } as object)).toThrow(
      exactly('Unknown limit "nope".'),
    )
    for (const value of [0, -1, 1.5, "5", null])
      expect(() => limits.resolveLimits({ maxCauseDepth: value } as object)).toThrow(
        exactly('Limit "maxCauseDepth" must be a positive safe integer.'),
      )
  })
})

describe("parser registry", () => {
  const parser = (over: Record<string, unknown> = {}) =>
    ({
      id: "p",
      priority: 0,
      contract: 1 as const,
      match: () => false,
      parse: () => undefined,
      ...over,
    }) as ErrorParser
  const badId = exactly("A parser needs an id of lower-case letters, digits and . _ : -.")

  it("starts empty", () => {
    expect(new parsers.ParserRegistry().snapshot()).toEqual([])
  })

  it.each(["a", "ab", "a1._:-", "a".repeat(64)])("accepts the id %#", (id) => {
    expect(new parsers.ParserRegistry([parser({ id })]).has(id)).toBe(true)
  })

  it.each(["", "1a", ".a", "!a", "a!", "Aa", "a".repeat(65), ["a"], 1])(
    "rejects the id %#",
    (id) => {
      expect(() => new parsers.ParserRegistry([parser({ id })])).toThrow(badId)
    },
  )

  it("rejects values that are not parser objects", () => {
    const registry = new parsers.ParserRegistry()
    const callable = Object.assign(() => undefined, parser())
    for (const value of [null, undefined, "p", callable])
      expect(() => registry.register(value as unknown as ErrorParser)).toThrow(badId)
  })

  it("rejects missing functions and bad priorities", () => {
    const registry = new parsers.ParserRegistry()
    for (const [over, missing] of [
      [{ match: 1 }, "match"],
      [{ parse: undefined }, "parse"],
      [{ contract: 2, match: 1 }, "contract: 1, match"],
    ] as const)
      expect(() => registry.register(parser(over))).toThrow(
        exactly(`CORE.INVALID_INPUT: parser "p" is missing ${missing}.`),
      )
    for (const priority of ["1", Number.NaN, Number.POSITIVE_INFINITY, undefined])
      expect(() => registry.register(parser({ priority }))).toThrow(
        exactly('Parser "p" needs a finite priority.'),
      )
  })

  it("orders by priority, then id in code-unit order", () => {
    const rows: [string, number][] = [
      ["b", 0],
      ["a.b", 0],
      ["z", 5],
      ["a", 0],
      ["a-b", 0],
      ["y", -1],
      ["c", 5],
    ]
    const registry = new parsers.ParserRegistry(
      rows.map(([id, priority]) => parser({ id, priority })),
    )
    const ordered = registry.snapshot()
    expect(ordered.map((p) => p.id)).toEqual(["c", "z", "a", "a-b", "a.b", "b", "y"])
    expect(Object.isFrozen(ordered)).toBe(true)
  })
})

describe("codes", () => {
  it("needs exactly two halves", () => {
    expect(codes.isErrorCode("APP.X")).toBe(true)
    for (const value of ["APP", "", "APP.X.Y", "APP.", ".X", 5]) {
      expect(codes.isErrorCode(value)).toBe(false)
    }
  })

  it("accepts only text as a base URL", () => {
    const [url, error] = codes.normalizeErrorsBaseUrl(
      new URL("https://docs.example/") as unknown as string,
    )
    expect(url).toBeUndefined()
    expect(error).toMatchObject({ identity: { code: "CORE.INVALID_INPUT" } })
  })
})
