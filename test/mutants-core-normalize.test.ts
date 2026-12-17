// Exact behaviour of the normalizer: options it cannot use, built-in recognition, parser output and diagnostics.
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  coreErrors,
  createRedactionPolicy,
  defineError,
  type ErrorParser,
  type NormalizedError,
  type NormalizeOptions,
  type ParserResult,
} from "../src/index.js"

const fresh = async (): Promise<typeof import("../src/index.js")> => {
  vi.resetModules()
  return import("../src/index.js")
}
const bad = <T = never>(value: unknown): T => value as T
const lib = await import("../src/index.js")
const full = { diagnostics: "full" } as const

const fixed = (result: Partial<ParserResult>): ErrorParser => ({
  id: "core.fixed",
  priority: 1,
  contract: 1,
  match: (input) => input === "go",
  parse: () => ({ definition: coreErrors.TIMEOUT, ...result }),
})
const parsed = (result: Partial<ParserResult>, options: NormalizeOptions = {}): NormalizedError =>
  lib.normalizeError("go", { parsers: [fixed(result)], ...options })
const define = (code: string, extra: Record<string, unknown> = {}) =>
  defineError(
    bad({
      namespace: "MC",
      code,
      category: "runtime",
      publicMessage: "Failed.",
      troubleshooting: null,
      ...extra,
    }),
  )
const metadataOf = (e: NormalizedError) => ({ ...e.diagnostics?.metadata })

describe("native error brand in a freshly loaded module", () => {
  const original = Object.getOwnPropertyDescriptor(Error, "isError")
  const stub = (value: unknown): void => {
    Object.defineProperty(Error, "isError", { value, configurable: true, writable: true })
  }
  afterEach(() => {
    vi.restoreAllMocks()
    if (original === undefined) Reflect.deleteProperty(Error, "isError")
    else Object.defineProperty(Error, "isError", original)
  })

  it("asks Error.isError by its name", async () => {
    const probe = {}
    stub((value: unknown) => value === probe)
    const m = await fresh()
    expect({ ...m.normalizeError(probe, full).diagnostics?.metadata }).toEqual({})
  })

  it("recognizes a real error by its stack getter when Error.isError is missing", async () => {
    stub(undefined)
    const m = await fresh()
    expect({ ...m.normalizeError(new Error(), full).diagnostics?.metadata }).toEqual({
      errorName: "Error",
    })
  })

  it("brands nothing when a new error has no stack getter", async () => {
    stub(undefined)
    const m = await fresh()
    const read = Reflect.getOwnPropertyDescriptor
    vi.spyOn(Reflect, "getOwnPropertyDescriptor").mockImplementation((target, key) =>
      key === "stack" ? undefined : read(target, key),
    )
    const out = m.normalizeError({}, full)
    expect({ ...out.diagnostics?.metadata }).toEqual({ thrownType: "object" })
  })
})

describe("options of normalizeError", () => {
  const dropped = [{ kind: "inspection-failed", where: "options" }]

  it.each([
    ["no options", undefined],
    ["null", null],
    ["an empty object", {}],
  ])("records nothing for %s", (_label, options) => {
    const out = lib.normalizeError("x", bad(options))
    expect("truncated" in out).toBe(false)
  })

  it.each([
    ["a number", 5],
    ["a string", "full"],
    [
      "an accessor option",
      {
        get parser() {
          return "nope"
        },
      },
    ],
    [
      "an option whose descriptor cannot be read",
      new Proxy(
        {},
        {
          getOwnPropertyDescriptor() {
            throw new Error("no")
          },
        },
      ),
    ],
    ["an unusable limit", { limits: { maxCauseDepth: -1 } }],
  ])("records exactly one dropped-options entry for %s", (_label, options) => {
    expect(lib.normalizeError("x", bad(options)).truncated).toStrictEqual(dropped)
  })

  it("adds the entry after what the error already lost", () => {
    const input = { message: "m", cause: { message: "c" } }
    const options = {
      limits: { maxCauseDepth: 1 },
      get parser() {
        return "nope"
      },
    }
    const out = lib.normalizeError(
      { ...input, cause: { message: "c", cause: input.cause } },
      bad(options),
    )
    expect(out.causes[0]?.truncated).toStrictEqual([
      { kind: "cause-depth", where: "causes", omitted: 1 },
    ])
    const rootCut = lib.normalizeError(
      {
        get x() {
          return 1
        },
        message: "m",
        errors: [1, 2],
      },
      bad({
        limits: { maxAggregateErrors: 1 },
        get parser() {
          return "nope"
        },
      }),
    )
    expect(rootCut.truncated).toStrictEqual([
      { kind: "aggregate-count", where: "aggregate", omitted: 1 },
      ...dropped,
    ])
  })

  it("adds no truncation list when a context cost nothing", () => {
    const out = lib.normalizeError("x", { context: { feature: "a" } })
    expect(out.context).toEqual({ feature: "a" })
    expect("truncated" in out).toBe(false)
  })

  it("returns a built error itself and gives it no causes of its own", () => {
    const built = lib.normalizeError(new Error("boom"))
    expect(built.causes).toEqual([])
    expect(lib.normalizeError(built)).toBe(built)
  })
})

describe("built-in recognition", () => {
  const def = define("REC", { retry: { retryable: "unknown" } })
  const normalizer = lib.createNormalizer({ definitions: [def] })

  it("publishes the fields and retry of a created error", () => {
    const out = normalizer.normalize(
      def.create({
        fields: [{ path: ["name"], code: "required" }],
        retry: { retryable: false, retryAfterMs: 5 },
      }),
    )
    expect(out.public.fields).toEqual([{ path: ["name"], code: "required" }])
    expect(out.retry).toEqual({ retryable: false, retryAfterMs: 5 })
  })

  it("ignores the retry of a value that is not an author's", () => {
    const out = normalizer.normalize({
      identity: def.identity,
      retry: { retryable: false, retryAfterMs: 5 },
    })
    expect(out.identity.code).toBe("MC.REC")
    expect(out.retry).toEqual({ retryable: "unknown" })
  })

  it("keeps the frames when the value also has a key that is the empty string", () => {
    const out = lib.normalizeError({
      "": "other",
      message: "hi",
      stack: "Error: hi\n    at f (/a.js:1:2)",
    })
    expect(out.diagnostics?.stack).toBe("    at f (/a.js:1:2)")
  })

  it("cuts the header by the message it read first", () => {
    let reads = 0
    const target = { message: "hi", stack: "Error: hi\n    at f (/a.js:1:2)" }
    const input = new Proxy(target, {
      getOwnPropertyDescriptor(o, key) {
        const d = Reflect.getOwnPropertyDescriptor(o, key)
        if (key === "message" && d !== undefined && ++reads > 1) return { ...d, value: "other" }
        return d
      },
    })
    expect(lib.normalizeError(input).diagnostics?.stack).toBe("    at f (/a.js:1:2)")
  })

  it("reads no message from a value whose message is not text", () => {
    const out = lib.normalizeError({ message: 5 }, full)
    expect(out.diagnostics?.thrownType).toBe("object")
    expect(out.diagnostics).not.toHaveProperty("message")
    expect(out).not.toHaveProperty("truncated")
  })
})

describe("parser results", () => {
  it.each(["fields", "causes", "aggregate"])("counts %s that is no list as a failure", (key) => {
    const out = parsed({ [key]: {} })
    expect(out.identity.code).toBe("CORE.UNKNOWN")
    expect(out.truncated).toStrictEqual([{ kind: "parser-failed", where: "core.fixed" }])
  })

  it("publishes no fields and records no cut for a maintainer definition", () => {
    const def = defineError({
      namespace: "MC",
      code: "MAINT",
      category: "runtime",
      audience: "maintainer",
    })
    const out = parsed({
      definition: def,
      fields: Array.from({ length: 60 }, () => ({ path: ["a"], code: "required" as const })),
    })
    expect("truncated" in out).toBe(false)
    expect(out.public.fields).toBeUndefined()
  })

  it.each([
    ["abc", "abc"],
    ["a.bc.de", "a.bc.de"],
    ["!abc", "?"],
    ["abc!", "?"],
  ])("shows the source %s as %s by default", async (source, shown) => {
    const m = await fresh()
    const out = m.normalizeError("go", {
      parsers: [fixed({ definition: m.coreErrors.TIMEOUT, diagnostics: { source } })],
    })
    expect(out.diagnostics?.source).toBe(shown)
  })

  it("keeps numbers, booleans, null and names, and masks other text and keys", () => {
    const out = parsed(
      {
        diagnostics: {
          metadata: {
            n: 5,
            b: true,
            z: null,
            o: { ok: "name", "bad key": "two words", list: [1, false, "x y", null] },
          },
          thrownMetadata: { thrown: "text" },
        },
      },
      { limits: { maxTraversalDepth: 20 } },
    )
    expect(out.identity.code).toBe("CORE.TIMEOUT")
    expect(JSON.parse(JSON.stringify(out.diagnostics?.metadata))).toEqual({
      n: 5,
      b: true,
      z: null,
      o: { ok: "name", "?": "?", list: [1, false, "?", null] },
    })
  })

  it("masks a bad top-level key", () => {
    const out = parsed({ diagnostics: { metadata: { "bad key": 1 } } })
    expect(metadataOf(out)).toEqual({ "?": 1 })
  })

  it("cuts nested objects below the fifth level", () => {
    const nest = (levels: number): unknown => (levels === 0 ? "leaf" : { a: nest(levels - 1) })
    const run = (levels: number) =>
      JSON.stringify(
        parsed(
          { diagnostics: { metadata: { k: nest(levels) } } },
          { limits: { maxTraversalDepth: 20 } },
        ).diagnostics?.metadata,
      )
    expect(run(5)).toBe('{"k":{"a":{"a":{"a":{"a":{"a":"leaf"}}}}}}')
    expect(run(7)).toBe('{"k":{"a":{"a":{"a":{"a":{"a":null}}}}}}')
  })

  it("cuts nested lists below the fifth level", () => {
    const nest = (levels: number): unknown => (levels === 0 ? 1 : [nest(levels - 1)])
    const out = parsed(
      { diagnostics: { metadata: { k: nest(7) } } },
      { limits: { maxTraversalDepth: 20 } },
    )
    expect(JSON.stringify(out.diagnostics?.metadata)).toBe('{"k":[[[[[null]]]]]}')
  })

  it("masks an original code that is not a name, except in full", () => {
    const diagnostics = { originalCode: "a-b" }
    expect(parsed({ diagnostics }).diagnostics?.originalCode).toBe("?")
    expect(parsed({ diagnostics }, full).diagnostics?.originalCode).toBe("a-b")
  })

  it.each([{ diagnostics: "authored" as const }, full])(
    "writes no original code when there is none (%o)",
    (options) => {
      expect(parsed({}, options).diagnostics).not.toHaveProperty("originalCode")
    },
  )

  it("fills a parser's fix from the parameters in full", () => {
    const out = parsed(
      {
        definition: define("NOFIX"),
        parameters: { who: "ada" },
        diagnostics: { fix: "Ask {who}." },
      },
      full,
    )
    expect(out.diagnostics?.fix).toBe("Ask ada.")
  })

  it("reads a parser's fix as thrown text and a definition's as the developer's", () => {
    const def = define("MAIL", { developerFix: "Write to dev@example.com." })
    expect(lib.normalizeError(def.create(), { ...full, definitions: [def] }).diagnostics?.fix).toBe(
      "Write to dev@example.com.",
    )
    const out = parsed({ diagnostics: { fix: "Write to ada@example.com." } }, full)
    expect(out.diagnostics?.fix).toBe("Write to [REDACTED].")
  })
})

describe("developer templates", () => {
  it.each([
    ["developerMessage", "message"],
    ["developerFix", "fix"],
  ] as const)("fills a definition's %s with an undeclared parameter", (key, field) => {
    const def = define("TPL", { [key]: "Item {item}." })
    const out = lib.normalizeError(def.create({ parameters: { item: "hat" } }), {
      definitions: [def],
    })
    expect(out.diagnostics?.[field]).toBe("Item hat.")
  })

  it("fills the fix a created error carries", () => {
    const def = define("OWNFIX")
    const out = lib.normalizeError(
      def.create({ parameters: { item: "hat" }, fix: "Buy {item}." }),
      {
        definitions: [def],
      },
    )
    expect(out.diagnostics?.fix).toBe("Buy hat.")
  })

  it("names the parameters in the records and applies path rules to them", () => {
    const def = define("PATH", { developerFix: "Use {acct}." })
    const loop: Record<string, unknown> = { acct: "plain" }
    loop["self"] = loop
    const redaction = createRedactionPolicy({ paths: ["diagnostics.parameters.acct"] })
    const out = lib.normalizeError(def.create({ parameters: loop }), {
      redaction,
      definitions: [def],
    })
    expect(out.diagnostics?.fix).toBe("Use [REDACTED].")
    expect(out.truncated).toContainEqual({ kind: "circular", where: "diagnostics.parameters" })
  })
})

describe("values of an error that is not an author's", () => {
  const code = coreErrors.TIMEOUT.identity.code

  it("keeps only what is there, under its own name", () => {
    expect(Object.keys(metadataOf(lib.normalizeError({ code }, full)))).toEqual(["thrownType"])
    const out = lib.normalizeError({ code, parameters: { a: 1 } }, full)
    expect(Object.keys(metadataOf(out))).toEqual(["parameters", "thrownType"])
  })

  it("never replaces metadata of the same name", () => {
    const out = lib.normalizeError(
      { code, metadata: { parameters: "mine" }, parameters: { a: 1 } },
      full,
    )
    expect(out.diagnostics?.metadata?.["parameters"]).toBe("mine")
  })

  it("records a cut as metadata and applies path rules to it", () => {
    const parameters: Record<string, unknown> = { acct: "plain" }
    parameters["self"] = parameters
    const redaction = createRedactionPolicy({ paths: ["diagnostics.metadata.acct"] })
    const out = lib.normalizeError({ code, parameters }, { ...full, redaction })
    expect(out.diagnostics?.metadata?.["parameters"]).toEqual({
      acct: "[REDACTED]",
      self: "[Circular]",
    })
    expect(out.truncated).toContainEqual({ kind: "circular", where: "diagnostics.metadata" })
  })
})

describe("thrown type and code of a normalized value", () => {
  it.each([
    ["TypeError", "TypeError"],
    ["1Abc", "Error"],
    ["Abc!", "Error"],
  ])("names %s as %s", async (name, thrownType) => {
    const m = await fresh()
    expect(m.normalizeError({ message: "m", name }).diagnostics?.thrownType).toBe(thrownType)
  })

  it.each([
    ["E", "E"],
    ["E_1.a:b-c", "E_1.a:b-c"],
    ["!abc", undefined],
    ["abc!", undefined],
  ])("keeps the code %s as %s", async (code, kept) => {
    const m = await fresh()
    expect(m.normalizeError({ code }).diagnostics?.originalCode).toBe(kept)
  })
})
