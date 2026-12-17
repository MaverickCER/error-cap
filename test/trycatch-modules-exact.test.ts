import { normalizeError } from "./full.js"
import { describe, expect, it, vi } from "vitest"
import {
  buildDefaultCatalog,
  createErrorReport,
  createErrorStore,
  createMessageResolver,
  defineError,
  defineErrorCatalog,
  definitionsFromReport,
  mergeReports,
  renderErrorReportMarkdown,
  reportDrift,
  toClientError,
  verifyCatalog,
  type ErrorReport,
  type MessageResolver,
  type NormalizedError,
  type ParserContext,
} from "../src/index.js"
import { objectKey, readIssueItems } from "../src/issue-list/index.js"

const make = (code: string, version = 1) =>
  defineError({
    namespace: "APP",
    code,
    version,
    category: "unknown",
    publicMessage: `${code}.`,
    troubleshooting: null,
  })

const report = (sources: Parameters<typeof createErrorReport>[0]["sources"]): ErrorReport =>
  createErrorReport({ package: "p", sources, omitCore: true })

const order = (value: ErrorReport): string[] => value.errors.map((e) => `${e.code}@${e.version}`)

const full = defineError({
  namespace: "APP",
  code: "FULL",
  category: "not-found",
  publicMessage: "Full.",
  alias: "full.alias",
  owner: "team",
  context: "when",
  developerFix: "fix it",
  docs: "https://example.com/full",
  deprecated: { since: "1.0.0" },
  diagnosticMetadataKeys: ["k"],
  parameters: { a: { type: "text", reason: "test" }, b: { type: "text", reason: "test" } },
  surfaces: ["thrown", "returned"],
  troubleshooting: { text: "Type it again.", action: "fix-input" },
})

const bareKeys = [
  "code",
  "version",
  "category",
  "messageId",
  "level",
  "groups",
  "message",
  "troubleshooting",
  "userFixable",
  "retry",
  "parameters",
  "surfaces",
]

describe("createErrorReport", () => {
  it("writes only the optional fields a definition has", () => {
    const value = report([make("BARE")])
    expect(Object.keys(value)).toEqual(["package", "errors"])
    expect(Object.keys(value.errors[0] ?? {})).toEqual(bareKeys)
  })

  it("lists the definitions of a catalog", () => {
    const catalog = defineErrorCatalog({ namespace: "APP", errors: { BARE: make("BARE") } })
    expect(order(report([catalog]))).toEqual(["APP.BARE@1"])
  })

  it.each([
    [
      ["B", 1],
      ["A", 2],
      ["C", 1],
      ["A", 1],
    ],
    [
      ["A", 1],
      ["B", 1],
      ["A", 2],
      ["C", 1],
    ],
    [
      ["C", 1],
      ["B", 1],
      ["A", 2],
      ["A", 1],
    ],
  ] as const)("sorts by code, then version %#", (...entries) => {
    const sources = entries.map(([code, version]) => make(code, version))
    expect(order(report(sources))).toEqual(["APP.A@1", "APP.A@2", "APP.B@1", "APP.C@1"])
  })
})

describe("renderErrorReportMarkdown", () => {
  const header = [
    "",
    "Generated from the package's error definitions. Do not edit by hand.",
    "",
    "| Code | Level | Category | Message id | Message | What the reader can do | What the developer does | Fixable by reader | Retry | Parameters | Surfaces |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ]

  it("writes exact rows", () => {
    const value = createErrorReport({
      package: "p",
      version: "2.0.0",
      sources: [full, make("ZED")],
      omitCore: true,
    })
    expect(renderErrorReportMarkdown(value)).toBe(
      [
        "# Errors of p 2.0.0",
        ...header,
        "| APP.FULL (deprecated) | info | not-found | app.full | Full. | fix-input: Type it again. | fix it | yes | unknown | a: text, b: text | thrown, returned |",
        "| APP.ZED | error | unknown | app.zed | ZED. | nothing |  | no | unknown |  | thrown, returned, experienced |",
        "",
      ].join("\n"),
    )
  })

  it("has no version in the title without one", () => {
    expect(renderErrorReportMarkdown(report([]))).toBe(["# Errors of p", ...header, ""].join("\n"))
  })
})

describe("catalogs", () => {
  const messages = { "app.bare": { en: "x" } }
  const definitions = [make("BARE")]

  it("names a bad locale", () => {
    expect(() => buildDefaultCatalog(definitions, "??")).toThrow(
      /^locale must be a language tag\.$/,
    )
    expect(() => verifyCatalog({ definitions, messages, defaultLocale: "??" })).toThrow(
      /^defaultLocale must be a language tag\.$/,
    )
  })

  it("requires no extra locale by default or for a value that is not a tag", () => {
    const options = { definitions, messages, defaultLocale: "en" }
    expect(verifyCatalog(options)).toEqual({ ok: true, problems: [] })
    expect(verifyCatalog({ ...options, locales: ["not a tag"] })).toEqual({
      ok: true,
      problems: [],
    })
  })

  it("reports an undeclared placeholder", () => {
    const result = verifyCatalog({
      definitions,
      messages: { "app.bare": { en: "{who}" } },
      defaultLocale: "en",
    })
    expect(result.problems).toEqual([
      { kind: "undeclared-placeholder", messageId: "app.bare", locale: "en", detail: "who" },
    ])
  })

  it("allows versions of one code to share an id", () => {
    const result = verifyCatalog({
      definitions: [make("BARE", 1), make("BARE", 2)],
      messages,
      defaultLocale: "en",
    })
    expect(result).toEqual({ ok: true, problems: [] })
  })
})

describe("mergeReports", () => {
  it("accepts an identical copy of a later version", () => {
    const both = report([make("A", 1), make("A", 2)])
    const later = report([make("A", 2)])
    expect(order(mergeReports("all", both, later))).toEqual(["APP.A@1", "APP.A@2"])
  })

  it("sorts versions of one code", () => {
    const merged = mergeReports("all", report([make("A", 1)]), report([make("A", 2)]))
    expect(order(merged)).toEqual(["APP.A@1", "APP.A@2"])
    const reversed = mergeReports("all", report([make("A", 2)]), report([make("A", 1)]))
    expect(order(reversed)).toEqual(["APP.A@1", "APP.A@2"])
  })
})

describe("definitionsFromReport", () => {
  it("round-trips every field", () => {
    const value = report([full, make("BARE")])
    expect(report(definitionsFromReport(value))).toStrictEqual(value)
  })
})

describe("reportDrift", () => {
  it("returns sorted lines", () => {
    const committed = report([make("A")])
    const generated = report([make("C"), make("B")])
    expect(reportDrift(committed, generated)).toEqual([
      "added APP.B@1",
      "added APP.C@1",
      "removed APP.A@1",
    ])
    const zed = report([make("Z")])
    expect(reportDrift(zed, committed)).toEqual(["added APP.A@1", "removed APP.Z@1"])
    expect(
      reportDrift(report([]), { ...generated, errors: [...generated.errors].reverse() }),
    ).toEqual(["added APP.B@1", "added APP.C@1"])
  })
})

describe("createErrorStore", () => {
  const named = (name: string, groups: string[] = []): NormalizedError => ({
    ...normalizeError(Object.assign(new Error("x"), { name })),
    groups,
  })
  const names = (rows: readonly { error: NormalizedError }[]): unknown[] =>
    rows.map((r) => r.error.diagnostics?.metadata?.["errorName"])

  it("keeps one entry when the limit is one", () => {
    const store = createErrorStore({ maxEntries: 1 })
    store.onNormalized(named("First"))
    store.onNormalized(named("Second"))
    expect(names(store.entries())).toEqual(["Second"])
    expect(store.total()).toBe(2)
  })

  it("keeps exactly the limit, dropping the least recent", () => {
    const store = createErrorStore({ maxEntries: 2 })
    for (const name of ["A", "B", "A", "C"]) store.onNormalized(named(name))
    expect(names(store.entries())).toEqual(["C", "A"])
  })

  it("refuses a limit below one", () => {
    expect(() => createErrorStore({ maxEntries: 0 })).toThrow(
      /^maxEntries must be a positive integer\.$/,
    )
  })

  it("has no times without a clock", () => {
    const store = createErrorStore()
    store.onNormalized(named("A"))
    expect(Object.keys(store.entries()[0] ?? {})).toEqual(["fingerprint", "error", "count"])
  })

  it("shows every level without a minimum", () => {
    const store = createErrorStore()
    store.onNormalized({ ...named("A"), level: "trace" })
    expect(store.entries()).toHaveLength(1)
    expect(store.entries({ minLevel: "debug" })).toHaveLength(0)
  })

  it("matches a group and its sub-groups", () => {
    const store = createErrorStore()
    store.onNormalized(named("Sub", ["payments:refunds"]))
    store.onNormalized(named("Exact", ["payments"]))
    store.onNormalized(named("Other", ["paymentsx"]))
    expect(names(store.entries({ group: "payments" }))).toEqual(["Exact", "Sub"])
  })
})

describe("toClientError", () => {
  it("has no parameters when the error has none", () => {
    expect("parameters" in toClientError(normalizeError(new Error("x")))).toBe(false)
  })

  it("accepts a resolver that returns no troubleshooting", () => {
    const real = createMessageResolver({ messages: {}, defaultLocale: "en" })
    const resolver: MessageResolver = {
      contract: 1,
      supportedLocales: [],
      text: real.text,
      resolve: () => ({ messageId: "m", message: "Text.", locale: "en", via: "exact" }),
    }
    const client = toClientError(normalizeError(new Error("x")), { resolver })
    expect(client.message).toBe("Text.")
    expect(client.troubleshooting).toStrictEqual({ action: "retry-later" })
  })
})

describe("issue lists", () => {
  const context = (props: Record<string, unknown>): ParserContext => ({
    limits: { maxValidationIssues: 5 } as never,
    inspect: vi.fn(() => new Map(Object.entries(props))),
    arrayLength: vi.fn((value) => (Array.isArray(value) ? value.length : undefined)),
    readArray: vi.fn((value) => (Array.isArray(value) ? value : undefined)),
    findDefinition: () => undefined,
  })

  it.each([null, "text", Object.assign(() => {}, { issues: [1] })])(
    "does not inspect input %#",
    (input) => {
      const ctx = context({ issues: [1] })
      expect(readIssueItems(input, ctx)).toBeUndefined()
      expect(ctx.inspect).not.toHaveBeenCalled()
    },
  )

  it.each([undefined, []])("reads no items for list %#", (issues) => {
    const ctx = context({ issues })
    expect(readIssueItems({}, ctx)).toBeUndefined()
    expect(ctx.readArray).not.toHaveBeenCalled()
  })

  it("returns the items and the total", () => {
    expect(readIssueItems({}, context({ issues: [1, 2] }))).toEqual({ items: [1, 2], total: 2 })
  })

  it("reads a numeric key", () => {
    expect(objectKey({}, context({ key: 0 }))).toBe(0)
  })
})
