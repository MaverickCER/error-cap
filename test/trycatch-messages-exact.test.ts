import { describe, expect, it } from "vitest"
import {
  createMessageResolver,
  defineError,
  fieldMessageMap,
  fieldProblems,
  matchLocale,
  normalizeError,
  parseAcceptLanguage,
  type NormalizedError,
} from "../src/index.js"

describe("parseAcceptLanguage", () => {
  it("reads at most 1000 characters", () => {
    expect(parseAcceptLanguage(`${"!".repeat(997)},fr`)).toEqual(["fr"])
    expect(parseAcceptLanguage(`${"!".repeat(1000)},fr`)).toEqual([])
  })

  it.each(["xq=0.5", "q=0.5x", "q x=0.5"])("ignores the parameter %s", (param) => {
    expect(parseAcceptLanguage(`fr;${param},en;q=0.9`)).toEqual(["fr", "en"])
  })

  it.each([" q=0.1", "q =0.1", "q=0.55", "q=0.1 ", "q= 0.1"])("reads the weight '%s'", (param) => {
    expect(parseAcceptLanguage(`fr;${param},en;q=0.9`)).toEqual(["en", "fr"])
  })

  it("keeps header order for equal weights", () => {
    expect(parseAcceptLanguage("de;q=0.5,fr,en,it;q=0.5")).toEqual(["fr", "en", "de", "it"])
  })
})

describe("matchLocale", () => {
  const options = { defaultLocale: "en" }

  it("drops subtags from the end, longest first", () => {
    expect(matchLocale(["zh-hant-tw"], ["zh", "zh-Hant"], options)).toEqual({
      locale: "zh-Hant",
      via: "language",
    })
    expect(matchLocale(["zh-hant-tw"], ["zh"], options)).toEqual({ locale: "zh", via: "language" })
  })

  it("never matches a supported value or a fallback that is not a tag", () => {
    const found = matchLocale(["fr"], ["not a tag"], {
      ...options,
      fallbacks: { fr: ["also bad"] },
    })
    expect(found).toEqual({ locale: "en", via: "default" })
  })

  it("uses a fallback before truncation", () => {
    const found = matchLocale(["es-mx"], ["es", "es-419"], {
      ...options,
      fallbacks: { "es-mx": ["es-419"] },
    })
    expect(found).toEqual({ locale: "es-419", via: "fallback" })
  })
})

const base = normalizeError(new Error("boom"))
const withPublic = (extra: Record<string, unknown>): NormalizedError => ({
  ...base,
  public: { ...base.public, ...extra } as never,
})

describe("field problems", () => {
  it("derives the message id from the code", () => {
    const fields = fieldProblems(withPublic({ fields: [{ path: ["a"], code: "taken" }] }))
    expect(fields).toStrictEqual([{ path: ["a"], code: "taken", messageId: "validation.taken" }])
  })

  it("maps only fields with a message and a path", () => {
    const map = fieldMessageMap([
      { path: ["a"], code: "invalid", messageId: "x" },
      { path: [], code: "invalid", messageId: "x", message: "none" },
      { path: ["b"], code: "invalid", messageId: "x", message: "first" },
      { path: ["b"], code: "invalid", messageId: "x", message: "second" },
    ])
    expect(Object.keys(map)).toEqual(["b"])
    expect(map["b"]).toBe("first")
  })

  it("is empty without fields", () => {
    expect(Object.keys(fieldMessageMap(undefined))).toEqual([])
  })
})

describe("createMessageResolver", () => {
  it("names a bad default locale", () => {
    expect(() => createMessageResolver({ messages: {}, defaultLocale: "??" })).toThrow(
      /^defaultLocale must be a language tag such as "en"\.$/,
    )
  })

  it("lists only locales with usable text", () => {
    const resolver = createMessageResolver({
      messages: {
        a: { en: "A", fr_CA: "B", "not a tag": "C", de: 5 as never, it: "" },
        b: undefined as never,
      },
      defaultLocale: "en",
    })
    expect(resolver.supportedLocales).toEqual(["en", "fr-ca"])
  })

  it("accepts a definition without troubleshooting", () => {
    const definition = defineError({
      namespace: "APP",
      code: "QUIET",
      category: "unknown",
      publicMessage: "Quiet.",
      troubleshooting: null,
    })
    const resolver = createMessageResolver({
      messages: {},
      defaultLocale: "en",
      definitions: [definition],
    })
    expect(resolver.text("app.quiet")).toEqual({ text: "Quiet.", locale: "und", via: "definition" })
  })

  it("has no text for an unknown id", () => {
    const resolver = createMessageResolver({ messages: {}, defaultLocale: "en" })
    expect(resolver.text("nope")).toBeUndefined()
  })

  it("reports how the default locale text was chosen", () => {
    const resolver = createMessageResolver({
      messages: { a: { en: "A", fr: "B" } },
      defaultLocale: "en",
    })
    expect(resolver.text("a", { locales: ["de"] })).toEqual({
      text: "A",
      locale: "en",
      via: "default",
    })
    expect(resolver.text("a", { acceptLanguage: "fr" })).toEqual({
      text: "B",
      locale: "fr",
      via: "exact",
    })
  })

  it("has no text when neither a match nor the default exists", () => {
    const resolver = createMessageResolver({ messages: { a: { fr: "B" } }, defaultLocale: "en" })
    expect(resolver.text("a")).toBeUndefined()
  })

  it("uses the formatter, and the built-in one when it throws", () => {
    const messages = { a: { en: "v {x}" } }
    const formatted = createMessageResolver({
      messages,
      defaultLocale: "en",
      format: (text, _values, locale) => `${locale}:${text}`,
    })
    expect(formatted.text("a", { values: { x: 1 } })?.text).toBe("en:v {x}")
    const broken = createMessageResolver({
      messages,
      defaultLocale: "en",
      format: () => {
        throw new Error("x")
      },
    })
    expect(broken.text("a", { values: { x: 1 } })?.text).toBe("v 1")
  })

  const resolver = createMessageResolver({
    messages: { "app.m": { en: "{a} {b} {c} {d}" }, "app.f": { en: "n {n}" } },
    defaultLocale: "en",
  })

  it("interpolates strings, numbers and booleans only", () => {
    const error = withPublic({
      messageId: "app.m",
      parameters: { a: "s", b: 2, c: false, d: { deep: 1 } },
    })
    expect(resolver.resolve(error).message).toBe("s 2 false {d}")
  })

  it("renders each field from the text of its code and the public values", () => {
    const resolver = createMessageResolver({
      messages: { "validation.taken": { en: "{a} is taken" } },
      defaultLocale: "en",
    })
    const error = withPublic({
      parameters: { a: "s" },
      fields: [
        { path: ["a"], code: "taken" },
        { path: ["b"], code: "required" },
      ],
    })
    expect(resolver.resolve(error).fields?.map((f) => f.message)).toEqual(["s is taken", undefined])
  })

  it("reports the error's own message, and no fields, when nothing is found", () => {
    const resolved = resolver.resolve(base)
    expect(resolved.message).toBe(base.public.message)
    expect(resolved.locale).toBe("und")
    expect(resolved.via).toBe("error")
    expect("fields" in resolved).toBe(false)
  })
})
