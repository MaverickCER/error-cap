import { createNormalizer, normalizeError } from "./full.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  buildDefaultCatalog,
  catalogFromReport,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  createErrorReport,
  createMessageResolver,
  createParserRegistry,
  createRedactionPolicy,
  defineError,
  definitionsFromReport,
  enrichError,
  fieldMessageMap,
  fail,
  fieldProblems,
  fromLocaleMaps,
  isAnyError,
  isError,
  logLevelOf,
  matchLocale,
  mergeCatalogs,
  mergeReports,
  parseAcceptLanguage,
  renderErrorReportMarkdown,
  reportDrift,
  toClientError,
  toLogProperties,
  tryCatch,
  verifyCatalog,
  withSnippet,
  type AbortSignalLike,
} from "../src/index.js"
import { canonicalTag } from "../src/messages/index.js"

const declined = defineError({
  namespace: "SHOP",
  code: "DECLINED",
  category: "payment",
  publicMessage: "The payment was declined.",
  parameters: { amount: { type: "integer" } },
  troubleshooting: { text: "Use another card for {amount}.", action: "use-another-method" },
  developerFix: "Read the decline code.",
  docs: "https://example.test/declined",
})
const silent = defineError({
  namespace: "SHOP",
  code: "SILENT",
  category: "unknown",
  publicMessage: "Nothing to do.",
  troubleshooting: null,
})

const never = (): Promise<never> => new Promise<never>(() => {})

/** An AbortSignal stand-in whose listeners are fired by hand and are never removed. */
function stickySignal(): AbortSignalLike & { fire(): void; aborted: boolean } {
  const listeners: (() => void)[] = []
  return {
    aborted: false,
    addEventListener: (_t: "abort", l: () => void) => void listeners.push(l),
    removeEventListener: () => {},
    fire() {
      for (const l of listeners) l()
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("isError and isAnyError", () => {
  const error = createNormalizer({ definitions: [declined] }).normalize(declined.create())

  it("matches on both code and version", () => {
    const v2 = defineError({
      namespace: "SHOP",
      code: "DECLINED",
      version: 2,
      category: "payment",
      publicMessage: "x",
      troubleshooting: null,
    })
    expect(isError(error, declined)).toBe(true)
    expect(isError(error, v2)).toBe(false)
    expect(isError(error, silent)).toBe(false)
    expect(isError(undefined, declined)).toBe(false)
  })

  it("isAnyError is true only when one of the list matches", () => {
    expect(isAnyError(error, [silent, declined])).toBe(true)
    expect(isAnyError(error, [silent, CORE_TIMEOUT])).toBe(false)
    expect(isAnyError(error, [])).toBe(false)
    expect(isAnyError(undefined, [declined])).toBe(false)
  })
})

describe("tryCatch argument checks", () => {
  it.each([
    ["null", null],
    ["not a signal", {}],
    ["a signal without aborted", { addEventListener: () => {} }],
    ["a string", "signal"],
  ])("rejects %s as options.signal without running the work", async (_name, signal) => {
    const work = vi.fn(() => 1)
    const [data, error] = await tryCatch(work, { signal: signal as never })
    expect(data).toBeUndefined()
    expect(error?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(error?.diagnostics?.metadata?.["parameter"]).toBe("options.signal")
    expect(work).not.toHaveBeenCalled()
  })

  it("answers synchronously for a sync function and asynchronously for a value when work is invalid", async () => {
    const promised = tryCatch({ then: 5 } as never)
    expect(promised).toBeInstanceOf(Promise)
    const [, error] = await promised
    expect(error?.diagnostics?.metadata?.["parameter"]).toBe("work")
    const [, nil] = await tryCatch(null as never)
    expect(nil?.identity.code).toBe("CORE.INVALID_INPUT")
  })

  it("applies custom redaction and context to its own core errors", async () => {
    const [, error] = await tryCatch(5 as never, {
      redaction: createRedactionPolicy({ keys: ["parameter"], replacement: "<hidden>" }),
      context: { requestId: "r-9" },
      limits: { maxStringLength: 500 },
    })
    expect(error?.diagnostics?.metadata?.["parameter"]).toBe("<hidden>")
    expect(error?.context).toEqual({ requestId: "r-9" })
    expect(error?.diagnostics?.stack).toBeUndefined()
  })

  it("serializes core errors too", async () => {
    const [, error] = await tryCatch(5 as never, { serialize: {} })
    expect(error?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(error).not.toHaveProperty("diagnostics")
  })

  it("still reports the thrown value when the normalize options are invalid", () => {
    const [data, error] = tryCatch(
      () => {
        throw new Error("boom")
      },
      { limits: { nope: 1 } as never },
    )
    expect(data).toBeUndefined()
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
    // Invalid options say nothing about what may be shown, so the text is left out.
    expect(error?.diagnostics).toBeUndefined()
  })
})

describe("tryCatch waiting", () => {
  it("returns a promise for a sync throw when a timeout is set", async () => {
    const result = tryCatch(
      (): number => {
        throw declined.create()
      },
      { timeoutMs: 1000, definitions: [declined] },
    )
    expect(result).toBeInstanceOf(Promise)
    const [, error] = await result
    expect(error?.identity.code).toBe("SHOP.DECLINED")
  })

  it("resolves a plain value from a function when a signal is set", async () => {
    const controller = new AbortController()
    const result = tryCatch(() => "ok", { signal: controller.signal })
    expect(result).toBeInstanceOf(Promise)
    expect(await result).toEqual(["ok", undefined])
  })

  it("reports cancellation when a sync function aborts its own signal", async () => {
    const controller = new AbortController()
    const [data, error] = await tryCatch(
      () => {
        controller.abort()
        return "late"
      },
      { signal: controller.signal },
    )
    expect(data).toBeUndefined()
    expect(error?.identity.code).toBe("CORE.CANCELLED")
  })

  it("reports cancellation for a promise when the signal had already fired", async () => {
    const controller = new AbortController()
    controller.abort()
    const [, error] = await tryCatch(never(), { signal: controller.signal })
    expect(error?.identity.code).toBe("CORE.CANCELLED")
  })

  it("treats a negative timeout as zero", async () => {
    const [, error] = await tryCatch(never(), { timeoutMs: -50 })
    expect(error?.identity.code).toBe("CORE.TIMEOUT")
    expect(error?.diagnostics?.metadata?.["timeoutMs"]).toBe(0)
  })

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["above the timer maximum", 2_147_483_648],
  ])("sets no timer for %s", async (_name, timeoutMs) => {
    vi.useFakeTimers()
    let release!: (v: number) => void
    const work = new Promise<number>((r) => {
      release = r
    })
    const result = tryCatch(work, { timeoutMs })
    expect(vi.getTimerCount()).toBe(0)
    release(3)
    expect(await result).toEqual([3, undefined])
  })

  it("clears its timer once the work settles", async () => {
    vi.useFakeTimers()
    const result = tryCatch(Promise.resolve(1), { timeoutMs: 5000 })
    expect(vi.getTimerCount()).toBe(1)
    expect(await result).toEqual([1, undefined])
    expect(vi.getTimerCount()).toBe(0)
  })

  it("keeps the timeout outcome when the work settles afterwards", async () => {
    let release!: (v: number) => void
    const work = new Promise<number>((r) => {
      release = r
    })
    const result = tryCatch(work, { timeoutMs: 0 })
    const outcome = await result
    release(1)
    await work
    expect(outcome[0]).toBeUndefined()
    expect(outcome[1]?.identity.code).toBe("CORE.TIMEOUT")
  })

  it("answers CORE.UNSUPPORTED_RUNTIME when there is no setTimeout", async () => {
    vi.stubGlobal("setTimeout", undefined)
    const [, error] = await tryCatch(never(), { timeoutMs: 10 })
    vi.unstubAllGlobals()
    expect(error?.identity.code).toBe("CORE.UNSUPPORTED_RUNTIME")
    expect(error?.diagnostics?.metadata?.["feature"]).toBe("setTimeout")
  })

  it("still settles when there is no clearTimeout", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("clearTimeout", undefined)
    expect(await tryCatch(Promise.resolve(2), { timeoutMs: 100 })).toEqual([2, undefined])
  })

  it("turns a then getter that fails on the second read into an identified error", async () => {
    let reads = 0
    const flaky = {
      get then(): unknown {
        if (reads++ > 0) throw new Error("second read")
        return () => {}
      },
    }
    const [, error] = await tryCatch(flaky as never, { diagnostics: "full" })
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
    expect(error?.diagnostics?.message).toBe("second read")
  })
})

describe("tryCatch without AbortController", () => {
  it("gives the work its own signal, fired once on timeout", async () => {
    vi.stubGlobal("AbortController", undefined)
    const fired = vi.fn()
    const removed = vi.fn()
    let signal!: AbortSignalLike
    const [, error] = await tryCatch(
      (context) => {
        signal = context.signal
        signal.addEventListener("abort", fired)
        signal.addEventListener("abort", removed)
        signal.removeEventListener("abort", removed)
        expect(signal.aborted).toBe(false)
        return never()
      },
      { timeoutMs: 0 },
    )
    expect(error?.identity.code).toBe("CORE.TIMEOUT")
    expect(signal.aborted).toBe(true)
    expect(fired).toHaveBeenCalledTimes(1)
    expect(removed).not.toHaveBeenCalled()
  })

  it("does not fire the work's signal twice when the caller's signal fires twice", async () => {
    vi.stubGlobal("AbortController", undefined)
    const caller = stickySignal()
    const fired = vi.fn()
    const result = tryCatch(
      ({ signal }) => {
        signal.addEventListener("abort", fired)
        return never()
      },
      { signal: caller },
    )
    caller.fire()
    caller.fire()
    const [, error] = await result
    expect(error?.identity.code).toBe("CORE.CANCELLED")
    expect(fired).toHaveBeenCalledTimes(1)
  })
})

describe("fromLocaleMaps and mergeCatalogs", () => {
  it("skips missing locale maps and missing texts", () => {
    const catalog = fromLocaleMaps({
      en: { a: "A", b: undefined as never },
      fr: undefined as never,
    })
    expect(Object.keys(catalog)).toEqual(["a"])
    expect({ ...catalog["a"] }).toEqual({ en: "A" })
  })

  it("lets later catalogs win per id and locale without changing the inputs", () => {
    const base = { a: { en: "one", fr: "un" }, b: { en: "bee" } }
    const override = { a: { en: "uno" }, c: { en: "sea" } }
    const merged = mergeCatalogs(base, override)
    expect({ ...merged }).toEqual({
      a: { en: "uno", fr: "un" },
      b: { en: "bee" },
      c: { en: "sea" },
    })
    expect(base.a.en).toBe("one")
  })

  it("treats an id with no texts as empty", () => {
    const merged = mergeCatalogs({ a: undefined as never }, { a: { en: "A" } })
    expect({ ...merged["a"] }).toEqual({ en: "A" })
  })

  it("never copies a __proto__ id", () => {
    const hostile = JSON.parse('{"__proto__":{"en":"x"},"ok":{"en":"y"}}')
    const merged = mergeCatalogs(hostile)
    expect(Object.keys(merged)).toEqual(["ok"])
    expect(({} as Record<string, unknown>)["en"]).toBeUndefined()
  })
})

describe("language tags", () => {
  it("canonicalizes or rejects", () => {
    expect(canonicalTag(" en_GB ")).toBe("en-gb")
    expect(canonicalTag("e")).toBeUndefined()
    expect(canonicalTag(7)).toBeUndefined()
  })

  it("honors maxRanges, header order for equal q, and ignores q above 1", () => {
    expect(parseAcceptLanguage("de, fr, en", 2)).toEqual(["de", "fr"])
    expect(parseAcceptLanguage("de;q=2, fr;level=1, en ; Q = 0.5")).toEqual(["fr", "en"])
  })

  it("keeps the supported spelling and skips invalid supported and fallback tags", () => {
    expect(matchLocale(["pt-br"], ["not a tag", "pt_BR"], { defaultLocale: "en" })).toEqual({
      locale: "pt_BR",
      via: "exact",
    })
    expect(
      matchLocale(["gsw"], ["de"], {
        defaultLocale: "en",
        fallbacks: { gsw: ["!!", "de"] },
      }),
    ).toEqual({ locale: "de", via: "fallback" })
  })
})

describe("message resolver text", () => {
  const resolver = createMessageResolver({
    messages: {
      greet: { en: "Hello {name}, {missing}", fr: "Bonjour {$name}", "bad tag!": "x" },
      partial: { de: "Nur Deutsch", en: 5 as never },
      gone: undefined as never,
    },
    defaultLocale: "en",
    fallbacks: { "br-fr": ["fr"] },
    definitions: [silent],
  })

  it("lists only locales that have usable text", () => {
    expect([...resolver.supportedLocales].sort()).toEqual(["de", "en", "fr"])
  })

  it("interpolates request values and leaves unknown placeholders", () => {
    expect(resolver.text("greet", { values: { name: "Ada" } })).toEqual({
      text: "Hello Ada, {missing}",
      locale: "en",
      via: "default",
    })
    expect(resolver.text("greet", { locales: ["br-FR"], values: { name: "Ada" } })).toEqual({
      text: "Bonjour Ada",
      locale: "fr",
      via: "fallback",
    })
    expect(resolver.text("greet", { acceptLanguage: "fr" })?.text).toBe("Bonjour {$name}")
  })

  it("uses the definition's English when the catalog has no usable language", () => {
    expect(resolver.text(silent.messageId)).toEqual({
      text: "Nothing to do.",
      locale: "und",
      via: "definition",
    })
    expect(resolver.text("partial", { locales: ["ja"] })).toBeUndefined()
    expect(resolver.text("gone")).toBeUndefined()
    expect(resolver.text("never-declared")).toBeUndefined()
  })

  it("passes the chosen locale to a custom formatter", () => {
    const format = vi.fn((text: string, _v: unknown, locale: string) => `${locale}:${text}`)
    const custom = createMessageResolver({
      messages: { id: { fr: "Salut" } },
      defaultLocale: "en",
      format,
    })
    expect(custom.text("id", { locales: ["fr-CA"] })?.text).toBe("fr:Salut")
  })

  it("omits help text when no language has the troubleshooting id", () => {
    const error = createNormalizer({ definitions: [declined] }).normalize(declined.create())
    const bare = createMessageResolver({ messages: {}, defaultLocale: "en" })
    expect(bare.resolve(error).troubleshooting).toEqual({
      id: "shop.declined.troubleshooting",
      action: "use-another-method",
    })
    const silentError = createNormalizer({ definitions: [silent] }).normalize(silent.create())
    expect(bare.resolve(silentError)).not.toHaveProperty("troubleshooting")
    expect(toClientError(silentError)).not.toHaveProperty("troubleshooting")
  })
})

describe("field problems", () => {
  const [, error] = fail(silent, {
    fields: [
      { path: ["address", 0, "street"], code: "min_length" },
      { path: ["name"], code: "required" },
      { path: ["name"], code: "taken" },
      { path: [], code: "min_length" },
    ],
  })

  it("returns undefined without fields", () => {
    expect(fieldProblems(normalizeError(new Error("x")))).toBeUndefined()
  })

  it("derives the message id from the code", () => {
    expect(fieldProblems(error)?.slice(0, 2)).toEqual([
      {
        path: ["address", 0, "street"],
        code: "min_length",
        messageId: "validation.min_length",
      },
      { path: ["name"], code: "required", messageId: "validation.required" },
    ])
    expect(fieldProblems(error)).toHaveLength(4)
  })

  it("translates each field with the request values", () => {
    const resolver = createMessageResolver({
      messages: {
        "validation.min_length": { en: "At least {min}" },
        "validation.required": { en: "Needed" },
      },
      defaultLocale: "en",
    })
    const { fields } = resolver.resolve(error, { values: { min: 3 } })
    expect(fields?.map((f) => f.message)).toEqual(["At least 3", "Needed", undefined, "At least 3"])
    expect(fieldMessageMap(fields)).toEqual({ "address.0.street": "At least 3", name: "Needed" })
  })

  it("maps nothing for undefined fields", () => {
    expect(fieldMessageMap(undefined)).toEqual({})
  })
})

describe("toClientError", () => {
  it("copies public parameters, retry and the correlation id only", () => {
    const error = enrichError(
      createNormalizer({ definitions: [declined] }).normalize(
        declined.create({ parameters: { amount: 5 }, metadata: { internal: "row-77" } }),
      ),
      { correlationId: "c-1", requestId: "r-1" },
    )
    const client = toClientError(error)
    expect(client.correlationId).toBe("c-1")
    expect(client.parameters).toEqual({ amount: 5 })
    expect(client.retry).toEqual({ retryable: "unknown" })
    expect(Object.isFrozen(client)).toBe(true)
    expect(JSON.stringify(client)).not.toMatch(/row-77|r-1|decline code|example\.test/)
  })
})

describe("toLogProperties", () => {
  it("flattens every diagnostic and context field", () => {
    const parsers = createParserRegistry([
      {
        id: "gateway",
        priority: 1,
        contract: 1 as const,
        match: (i) => i === "go",
        parse: () => ({
          definition: declined,
          causes: ["c"],
          aggregate: ["a", "b"],
          truncations: [{ kind: "validation-issues" as const }],
          diagnostics: {
            message: "gateway said no",
            source: "gateway",
            provider: "acme",
            originalCode: "51",
          },
        }),
      },
    ])
    const context = {
      requestId: "r",
      correlationId: "c",
      traceId: "t",
      operation: "pay",
      feature: "checkout",
    }
    const error = createNormalizer({ definitions: [declined], parsers, context }).normalize("go")
    const log = toLogProperties(error)
    expect(log).toMatchObject({
      errorCode: "SHOP.DECLINED",
      errorVersion: 1,
      errorCategory: "payment",
      level: "warning",
      retryable: "unknown",
      causeCount: 1,
      aggregateCount: 2,
      truncated: ["validation-issues"],
      errorMessage: "gateway said no",
      fix: "Read the decline code.",
      docs: "https://example.test/declined",
      provider: "acme",
      originalCode: "51",
      nextStep: "use-another-method",
      ...context,
    })
    expect(Object.isFrozen(log)).toBe(true)
    expect(logLevelOf(error)).toBe("warning")
  })

  it("renders the origin and snippet", () => {
    const thrown = new Error("boom")
    thrown.stack = "Error: boom\n    at load (/app/load.ts:1:7)"
    const error = withSnippet(normalizeError(thrown), "const value = 1")
    const log = toLogProperties(error)
    expect(log["origin"]).toBe("/app/load.ts:1:7")
    expect(log["snippet"]).toBe("const ⟦v⟧alue = 1")
  })

  it("has no next step when the reader can do nothing", () => {
    const error = createNormalizer({ definitions: [silent] }).normalize(silent.create())
    const log = toLogProperties(error)
    expect(log["errorCode"]).toBe("SHOP.SILENT")
    expect(log).not.toHaveProperty("nextStep")
  })

  it("omits everything optional when diagnostics are off", () => {
    const error = createNormalizer({ diagnostics: "off" }).normalize(new Error("boom"))
    expect(Object.keys(toLogProperties(error)).sort()).toEqual(
      [
        "causeCount",
        "errorCategory",
        "errorCode",
        "errorVersion",
        "fingerprint",
        "groups",
        "level",
        "messageId",
        "nextStep",
        "retryable",
      ].sort(),
    )
  })
})

describe("reports", () => {
  const rich = defineError({
    namespace: "LIB",
    code: "OLD",
    category: "conflict",
    publicMessage: "Old | message\nsecond line",
    troubleshooting: { text: "Wait {seconds}.", action: "wait" },
    parameters: { seconds: { type: "text", reason: "test" } },
    alias: "lib/old",
    owner: "team-lib",
    context: "Shown on save.",
    developerFix: "Release the lock.",
    docs: "https://example.test/old",
    deprecated: { since: "2.0.0", replacedBy: "LIB.NEW" },
    groups: ["lib:save"],
    level: "fatal",
    surfaces: ["returned"],
    retry: { retryable: true, retryAfterMs: 10 },
  })
  const second = defineError({
    namespace: "LIB",
    code: "OLD",
    version: 2,
    category: "conflict",
    publicMessage: "Newer.",
    troubleshooting: { text: "Fix it.", action: "fix-input" },
  })
  const report = createErrorReport({
    package: "lib",
    version: "3.1.0",
    sources: [second, { definitions: [rich] }],
    omitCore: true,
  })

  it("orders versions of one code and marks what the reader can fix", () => {
    expect(report.version).toBe("3.1.0")
    expect(report.errors.map((e) => [e.version, e.userFixable])).toEqual([
      [1, false],
      [2, true],
    ])
    expect(Object.isFrozen(report.errors)).toBe(true)
  })

  it("escapes pipes and newlines and marks deprecated rows in Markdown", () => {
    const markdown = renderErrorReportMarkdown(report)
    const rows = markdown.trimEnd().split("\n")
    expect(rows[0]).toBe("# Errors of lib 3.1.0")
    expect(rows).toHaveLength(8)
    expect(rows[6]).toContain("| LIB.OLD (deprecated) | fatal | conflict |")
    expect(rows[6]).toContain("Old \\| message second line")
    expect(rows[6]).toContain("| wait: Wait \\{seconds\\}. | Release the lock. | no | true |")
    expect(rows[7]).toContain("| yes | unknown |")
  })

  it("renders a heading without a version and 'nothing' when there is no next step", () => {
    const markdown = renderErrorReportMarkdown(
      createErrorReport({ package: "p", sources: [silent], omitCore: true }),
    )
    expect(markdown.split("\n")[0]).toBe("# Errors of p")
    expect(markdown).toContain("| Nothing to do. | nothing |  | no |")
  })

  it("rebuilds every optional field from a published report", () => {
    const published = JSON.parse(JSON.stringify(report))
    const rebuilt = definitionsFromReport(published)
    const again = createErrorReport({
      package: "lib",
      version: "3.1.0",
      sources: rebuilt,
      omitCore: true,
    })
    expect(JSON.stringify(again)).toBe(JSON.stringify(report))
    const nothing = createErrorReport({ package: "p", sources: [silent], omitCore: true })
    expect(definitionsFromReport(nothing)[0]).not.toHaveProperty("troubleshooting")
  })

  it("builds catalogs keyed by the canonical tag", () => {
    const fromDefinitions = buildDefaultCatalog([rich, silent], "en_GB")
    expect({ ...fromDefinitions["lib.old.troubleshooting"] }).toEqual({
      "en-gb": "Wait {seconds}.",
    })
    expect(fromDefinitions["shop.silent.troubleshooting"]).toBeUndefined()
    const fromReport = catalogFromReport(
      createErrorReport({ package: "p", sources: [rich, silent], omitCore: true }),
      "FR",
    )
    expect({ ...fromReport["lib.old.troubleshooting"] }).toEqual({ fr: "Wait {seconds}." })
    expect(Object.keys(fromReport).sort()).toEqual([
      "lib.old",
      "lib.old.troubleshooting",
      "shop.silent",
    ])
    expect(() => buildDefaultCatalog([rich], "!")).toThrow(/language tag/)
    expect(() => catalogFromReport(report, "!")).toThrow(/language tag/)
  })

  it("lists added, changed and removed entries in order", () => {
    const committed = createErrorReport({
      package: "p",
      sources: [rich, silent],
      omitCore: true,
    })
    const generated = createErrorReport({
      package: "p",
      sources: [second, silent],
      omitCore: true,
    })
    expect(reportDrift(committed, generated)).toEqual(["added LIB.OLD@2", "removed LIB.OLD@1"])
  })

  it("merges sorted by code and version and refuses a differing redeclaration", () => {
    const a = createErrorReport({ package: "a", sources: [silent, second], omitCore: true })
    const b = createErrorReport({ package: "b", sources: [rich], omitCore: true })
    const merged = mergeReports("app", a, b)
    expect(merged.package).toBe("app")
    expect(merged.errors.map((e) => `${e.code}@${e.version}`)).toEqual([
      "LIB.OLD@1",
      "LIB.OLD@2",
      "SHOP.SILENT@1",
    ])
    const changed = {
      ...b,
      package: "c",
      errors: b.errors.map((e) => ({ ...e, message: "Changed." })),
    }
    expect(() => mergeReports("app", b, changed)).toThrow(
      "LIB.OLD@1 is declared differently by b and c.",
    )
    expect(mergeReports("app", b, b).errors).toHaveLength(1)
  })
})

describe("verifyCatalog", () => {
  it("is ok for a complete catalog and ignores keys that are not language tags", () => {
    const result = verifyCatalog({
      definitions: [silent],
      messages: { "shop.silent": { EN: "Nothing.", "not a tag": "{nope}" } },
      defaultLocale: "en",
      locales: ["en"],
    })
    expect(result).toEqual({ ok: true, problems: [] })
  })

  it("reports a missing default text and a shared troubleshooting id by both codes", () => {
    const help = { text: "t", action: "retry" as const, id: "shared.help" }
    const one = defineError({
      namespace: "V",
      code: "ONE",
      category: "unknown",
      publicMessage: "1",
      troubleshooting: help,
    })
    const two = defineError({
      namespace: "V",
      code: "TWO",
      category: "unknown",
      publicMessage: "2",
      troubleshooting: help,
    })
    const { ok, problems } = verifyCatalog({
      definitions: [one, two],
      messages: { "v.one": { en: "1" }, "v.two": { en: "2" } },
      defaultLocale: "en",
      requireDeveloperFix: true,
    })
    expect(ok).toBe(false)
    expect(problems).toContainEqual({
      kind: "duplicate-id",
      messageId: "shared.help",
      detail: "V.ONE and V.TWO",
    })
    expect(problems).toContainEqual({
      kind: "missing-default",
      messageId: "shared.help",
      locale: "en",
    })
    expect(problems.filter((p) => p.kind === "missing-developer-fix")).toHaveLength(2)
  })

  it("does not ask for a developer fix when the reader fixes the input", () => {
    const fixable = defineError({
      namespace: "V",
      code: "INPUT",
      category: "validation",
      publicMessage: "m",
      troubleshooting: { text: "Correct it.", action: "fix-input" },
    })
    const { ok } = verifyCatalog({
      definitions: [fixable],
      messages: buildDefaultCatalog([fixable]),
      defaultLocale: "en",
      requireDeveloperFix: true,
    })
    expect(ok).toBe(true)
  })

  it("throws for a default locale that is not a tag", () => {
    expect(() => verifyCatalog({ definitions: [], messages: {}, defaultLocale: "?" })).toThrow(
      TypeError,
    )
  })

  it("accepts CORE definitions that the registry already holds", () => {
    const { ok } = verifyCatalog({
      definitions: [CORE_UNKNOWN],
      messages: buildDefaultCatalog([CORE_UNKNOWN]),
      defaultLocale: "en",
    })
    expect(ok).toBe(true)
  })
})
