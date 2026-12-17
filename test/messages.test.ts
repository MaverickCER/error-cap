import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  buildDefaultCatalog,
  createErrorReport,
  createMessageResolver,
  defineError,
  fromLocaleMaps,
  matchLocale,
  parseAcceptLanguage,
  renderErrorReportMarkdown,
  toClientError,
  toLogProperties,
  verifyCatalog,
  coreErrors,
} from "../src/index.js"
import { normalizeValidationIssues } from "../src/standard-schema/index.js"

const out = defineError({
  namespace: "PAY",
  code: "DECLINED",
  category: "payment",
  publicMessage: "The payment could not be completed.",
  parameters: { amount: { type: "text", reason: "test" } },
  troubleshooting: { text: "Use a different card for {amount}.", action: "use-another-method" },
  developerFix: "Check the decline code in the diagnostics.",
  docs: "https://example.test/errors/pay-declined",
})
const nTh = defineError({
  namespace: "PAY",
  code: "SILENT",
  category: "unknown",
  publicMessage: "x",
  troubleshooting: null,
})

describe("locale matching", () => {
  it("parses Accept-Language by q, ignoring junk and q=0, bounded", () => {
    expect(parseAcceptLanguage("fr-CA;q=0.7, en;q=0.9, *;q=0.1, de;q=0, x, es_MX")).toEqual([
      "es-mx",
      "en",
      "fr-ca",
    ])
    expect(parseAcceptLanguage("a".repeat(5000))).toEqual([])
    expect(parseAcceptLanguage(42)).toEqual([])
    expect(
      parseAcceptLanguage(
        Array.from({ length: 100 }, (_, i) => `l${String.fromCharCode(97 + (i % 26))}`).join(","),
      ).length,
    ).toBeLessThanOrEqual(20)
  })
  it("exact, then explicit fallback, then language, then default", () => {
    const o = { defaultLocale: "en", fallbacks: { "es-mx": ["es-419"] } }
    expect(matchLocale(["fr-CA"], ["fr", "en"], o)).toEqual({ locale: "fr", via: "language" })
    expect(matchLocale(["es-MX"], ["es", "es-419"], o)).toEqual({
      locale: "es-419",
      via: "fallback",
    })
    expect(matchLocale(["pt-BR", "fr"], ["fr", "en"], o)).toEqual({ locale: "fr", via: "exact" })
    expect(matchLocale(["ja"], ["fr"], o)).toEqual({ locale: "en", via: "default" })
    expect(matchLocale(["zz-!!"], ["fr"], o).via).toBe("default")
  })
})

describe("message resolver", () => {
  const messages = fromLocaleMaps({
    en: {
      "pay.declined": "The payment was declined.",
      "pay.declined.troubleshooting": "Use a different card for {amount}.",
    },
    fr: {
      "pay.declined": "Le paiement a été refusé.",
      "pay.declined.troubleshooting": "Utilisez une autre carte pour {$amount}.",
    },
  })
  const resolver = createMessageResolver({ messages, defaultLocale: "en", definitions: [out] })
  const error = createNormalizer({ definitions: [out] }).normalize(
    out.create({ parameters: { amount: "€5", ignored: "x" } }),
  )
  it("translates to the reader's language with a regional tag, filling declared parameters", () => {
    const r = resolver.resolve(error, { acceptLanguage: "fr-CA,fr;q=0.8,en;q=0.5" })
    expect(r.message).toBe("Le paiement a été refusé.")
    expect(r.locale).toBe("fr")
    expect(r.troubleshooting).toMatchObject({
      action: "use-another-method",
      text: "Utilisez une autre carte pour €5.",
      locale: "fr",
    })
  })
  it("falls back to the default language, then to the definition's English, never to empty", () => {
    expect(resolver.resolve(error, { locales: ["ja"] }).message).toBe("The payment was declined.")
    const sparse = createMessageResolver({ messages: {}, defaultLocale: "en", definitions: [out] })
    const r = sparse.resolve(error, { locales: ["fr"] })
    expect(r.message).toBe("The payment could not be completed.")
    expect(r.via).toBe("definition")
    expect(r.troubleshooting?.text).toBe("Use a different card for €5.")
    const bare = createMessageResolver({ messages: {}, defaultLocale: "en" })
    expect(bare.resolve(error).message).toBe("The payment could not be completed.")
    expect(bare.resolve(error).via).toBe("error")
  })
  it("a custom formatter can replace interpolation and a throwing one falls back", () => {
    const f = createMessageResolver({
      messages,
      defaultLocale: "en",
      format: (t) => t.toUpperCase(),
    })
    expect(f.resolve(error).message).toBe("THE PAYMENT WAS DECLINED.")
    const g = createMessageResolver({
      messages,
      defaultLocale: "en",
      format: () => {
        throw new Error("x")
      },
    })
    expect(g.resolve(error).troubleshooting?.text).toBe("Use a different card for €5.")
  })
  it("rejects a bad default locale and ignores prototype keys in maps", () => {
    expect(() => createMessageResolver({ messages: {}, defaultLocale: "!!" })).toThrow(TypeError)
    const m = fromLocaleMaps(JSON.parse('{"en":{"__proto__":"x","a.b":"ok"}}'))
    expect(Object.keys(m)).toEqual(["a.b"])
  })
})

describe("client errors", () => {
  const error = createNormalizer({ definitions: [out] }).normalize(
    Object.assign(out.create({ parameters: { amount: "€5" }, fix: "Look at decline code 51." }), {
      stack: "STACKTRACE",
    }),
  )
  it("without a server map the client gets the message id to translate", () => {
    const c = toClientError(error)
    expect(c.messageId).toBe("pay.declined")
    expect(c.troubleshooting).toMatchObject({
      action: "use-another-method",
      id: "pay.declined.troubleshooting",
    })
    const text = JSON.stringify(c)
    expect(text).not.toMatch(/STACKTRACE|decline code|diagnostics|example\.test/)
  })
  it("with a server map the text replaces the id, and the real message stays server side", () => {
    const resolver = createMessageResolver({
      messages: fromLocaleMaps({
        en: { "pay.declined": "Declined.", "pay.declined.troubleshooting": "Try another card." },
        de: { "pay.declined": "Abgelehnt.", "pay.declined.troubleshooting": "Andere Karte." },
      }),
      defaultLocale: "en",
    })
    const c = toClientError(error, { resolver, acceptLanguage: "de-AT" })
    expect(c.message).toBe("Abgelehnt.")
    expect(c.messageId).toBeUndefined()
    expect(c.troubleshooting).toEqual({ action: "use-another-method", text: "Andere Karte." })
    expect(toClientError(error, { resolver, keepMessageId: true }).messageId).toBe("pay.declined")
    expect(error.diagnostics?.stack).toBe("STACKTRACE")
    expect(error.diagnostics?.fix).toBe("Look at decline code 51.")
  })
  it("a validation error carries failing fields, optionally with their own message ids", () => {
    const e = normalizeValidationIssues([
      { message: "Required", path: ["email"] },
      { message: "x", path: ["age"] },
    ])
    const c = toClientError(e)
    expect(c.fields).toEqual([
      { path: ["email"], code: "invalid", messageId: "validation.invalid" },
      { path: ["age"], code: "invalid", messageId: "validation.invalid" },
    ])
    expect(c.troubleshooting?.action).toBe("fix-input")
  })
  it("log properties are flat and carry the developer's next step and stack, and nothing is logged", () => {
    const p = toLogProperties(error)
    expect(p).toMatchObject({
      errorCode: "PAY.DECLINED",
      messageId: "pay.declined",
      fix: "Look at decline code 51.",
      stack: "STACKTRACE",
      nextStep: "use-another-method",
    })
  })
})

describe("report and verification", () => {
  it("lists every declared error deterministically, with developer fixes", () => {
    const report = createErrorReport({ package: "demo", version: "1.0.0", sources: [out, nTh] })
    expect(report.errors.map((e) => e.code)).toEqual([
      "CORE.CALLBACK_FAILED",
      "CORE.CANCELLED",
      "CORE.DESERIALIZATION_FAILED",
      "CORE.INTERNAL_DEFECT",
      "CORE.INVALID_INPUT",
      "CORE.TIMEOUT",
      "CORE.UNKNOWN",
      "CORE.UNSUPPORTED_RUNTIME",
      "CORE.UNSUPPORTED_SCHEMA",
      "PAY.DECLINED",
      "PAY.SILENT",
    ])
    expect(JSON.stringify(createErrorReport({ package: "demo", sources: [out] }))).toBe(
      JSON.stringify(createErrorReport({ package: "demo", sources: [out] })),
    )
    const md = renderErrorReportMarkdown(report)
    expect(md).toContain("pay.declined")
    expect(md).toContain("Check the decline code")
    expect(report.errors.find((e) => e.code === "PAY.SILENT")?.troubleshooting).toBeNull()
    expect(() => createErrorReport({ package: "d", sources: [out, out] })).toThrow()
    expect(createErrorReport({ package: "d", sources: [], omitCore: true }).errors).toHaveLength(0)
  })
  it("verifyCatalog finds missing translations, undeclared placeholders, duplicates and unknown ids", () => {
    const messages = fromLocaleMaps({
      en: { "pay.declined": "No {nope}", "pay.declined.troubleshooting": "ok", stray: "x" },
      fr: { "pay.declined": "Non" },
    })
    const r = verifyCatalog({
      definitions: [out],
      messages,
      defaultLocale: "en",
      locales: ["fr"],
      requireDeveloperFix: true,
    })
    const kinds = r.problems.map((p) => `${p.kind}:${p.messageId}:${p.locale ?? ""}`).sort()
    expect(kinds).toEqual([
      "missing-translation:pay.declined.troubleshooting:fr",
      "undeclared-placeholder:pay.declined:en",
      "unknown-id:stray:",
    ])
    const clash = defineError({
      namespace: "PAY",
      code: "OTHER",
      category: "unknown",
      publicMessage: "y",
      messageId: "pay.declined",
      troubleshooting: null,
    })
    expect(
      verifyCatalog({ definitions: [out, clash], messages: {}, defaultLocale: "en" }).problems.some(
        (p) => p.kind === "duplicate-id",
      ),
    ).toBe(true)
    expect(
      verifyCatalog({
        definitions: [clash],
        messages: {},
        defaultLocale: "en",
        requireDeveloperFix: true,
      }).problems.some((p) => p.kind === "missing-developer-fix"),
    ).toBe(true)
  })
  it("the default catalog is complete for its own definitions, including core errors", () => {
    const all = [out, nTh, ...Object.values(coreErrors)]
    const r = verifyCatalog({
      definitions: all,
      messages: buildDefaultCatalog(all),
      defaultLocale: "en",
      requireDeveloperFix: false,
    })
    expect(r.problems).toEqual([])
  })
  it("requires troubleshooting to be stated and message ids to be valid", () => {
    expect(() =>
      defineError({ namespace: "A", code: "B", category: "unknown", publicMessage: "m" } as never),
    ).toThrow()
    expect(() =>
      defineError({
        namespace: "A",
        code: "B",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: { text: "t", action: "nope" as never },
      }),
    ).toThrow()
    expect(() =>
      defineError({
        namespace: "A",
        code: "B",
        category: "unknown",
        publicMessage: "m",
        messageId: "bad\nid",
        troubleshooting: null,
      }),
    ).toThrow()
  })
  it("unknown errors still get a message id and a plain next step", () => {
    const e = normalizeError(new Error("boom"))
    expect(e.public.messageId).toBe("core.unknown")
    expect(e.public.troubleshooting?.action).toBe("retry-later")
  })
})

import {
  catalogFromReport,
  definitionsFromReport,
  mergeReports,
  reportDrift,
} from "../src/index.js"

describe("published reports", () => {
  const rep = createErrorReport({ package: "a", sources: [out] })
  it("round-trips through JSON into definitions and a catalog, so an app need not import the package", () => {
    const published = JSON.parse(JSON.stringify(rep))
    const defs = definitionsFromReport(published)
    const n = createNormalizer({
      definitions: defs.filter((d) => !d.identity.code.startsWith("CORE.")),
    })
    expect(n.normalize({ code: "PAY.DECLINED" }).public.messageId).toBe("pay.declined")
    expect(catalogFromReport(published)["pay.declined"]).toEqual({
      en: "The payment could not be completed.",
    })
    expect(reportDrift(rep, createErrorReport({ package: "a", sources: [out] }))).toEqual([])
  })
  it("merges reports, shares identical core entries, and refuses conflicts and shared ids", () => {
    const other = defineError({
      namespace: "AUTH",
      code: "EXPIRED",
      category: "authentication",
      publicMessage: "x",
      troubleshooting: null,
    })
    const merged = mergeReports("app", rep, createErrorReport({ package: "b", sources: [other] }))
    expect(merged.errors.filter((e) => e.code === "CORE.UNKNOWN")).toHaveLength(1)
    expect(merged.errors.some((e) => e.code === "AUTH.EXPIRED")).toBe(true)
    const clash = defineError({
      namespace: "AUTH",
      code: "CLASH",
      category: "unknown",
      publicMessage: "x",
      messageId: "pay.declined",
      troubleshooting: null,
    })
    expect(() =>
      mergeReports("app", rep, createErrorReport({ package: "c", sources: [clash] })),
    ).toThrow(/pay.declined/)
  })
  it("reports drift", () => {
    const changed = createErrorReport({
      package: "a",
      sources: [
        defineError({
          namespace: "PAY",
          code: "DECLINED",
          category: "payment",
          publicMessage: "Different.",
          parameters: { amount: { type: "text", reason: "test" } },
          troubleshooting: null,
        }),
      ],
    })
    expect(reportDrift(rep, changed)).toContain("changed PAY.DECLINED@1")
  })
  it("aliases let an older code find the definition, sentence keys are allowed as message ids, and duplicate aliases are refused", () => {
    const d = defineError({
      namespace: "RESULT",
      code: "INVALID_INPUT",
      category: "validation",
      publicMessage: "An argument is not valid.",
      messageId: "An argument is not valid",
      alias: "result/invalid-input",
      troubleshooting: null,
    })
    const n = createNormalizer({ definitions: [d] })
    expect(n.normalize({ code: "result/invalid-input" }).identity.code).toBe("RESULT.INVALID_INPUT")
    expect(n.normalize({ code: "result/invalid-input" }).public.messageId).toBe(
      "An argument is not valid",
    )
    const e = defineError({
      namespace: "RESULT",
      code: "OTHER",
      category: "unknown",
      publicMessage: "x",
      alias: "result/invalid-input",
      troubleshooting: null,
    })
    expect(() => createNormalizer({ definitions: [d, e] })).toThrow(/Alias/)
  })
})
