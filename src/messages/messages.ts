import { described, ownView } from "../built/index.js"
import { TOKEN } from "../fill/index.js"
import type { ErrorDefinition } from "../definitions/index.js"
import type { NormalizedError, PublicFieldProblem, TroubleshootingAction } from "../types/index.js"

/** Text by message id, then by locale: `{ "payment.insufficient_funds": { en: "...", fr: "..." } }`. */
export type MessageCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>

/**
 * Turns `{ en: { id: text }, fr: { id: text } }` (the layout most i18n tools use) into a {@link MessageCatalog}.
 * The id `__proto__` is skipped.
 * @param maps - Message text by locale, then by message id.
 * @returns A catalog keyed by message id, then by locale, ready for {@link createMessageResolver}.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fromLocaleMaps } from "@maverickcer/error-cap"
 *
 * const catalog = fromLocaleMaps({
 *   en: { "orders.not_found": "We could not find that order." },
 *   fr: { "orders.not_found": "Nous n'avons pas trouvé cette commande." },
 * })
 * catalog["orders.not_found"]?.["fr"] // "Nous n'avons pas trouvé cette commande."
 * ```
 */
export function fromLocaleMaps(
  maps: Readonly<Record<string, Readonly<Record<string, string>>>>,
): MessageCatalog {
  const out: Record<string, Record<string, string>> = Object.create(null)
  for (const locale of Object.keys(maps)) {
    const map = maps[locale]
    if (map === undefined) continue
    for (const id of Object.keys(map)) {
      const text = map[id]
      if (text === undefined || id === "__proto__") continue
      const entry = (out[id] ??= Object.create(null) as Record<string, string>)
      entry[locale] = text
    }
  }
  return out
}

const TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,7}$/
const MAX_HEADER = 1000

/**
 * Lower-cases a language tag and turns `_` into `-`. Returns undefined for anything that is not a language tag.
 * @param tag - The value to read, such as `"en_GB"`. Any non-string gives undefined.
 * @returns The canonical tag, for example `"en-gb"`, or undefined.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * canonicalTag("en_GB") // "en-gb"
 * canonicalTag("not a tag") // undefined
 * ```
 */
export function canonicalTag(tag: unknown): string | undefined {
  if (typeof tag !== "string") return undefined
  const t = tag.trim().replace(/_/g, "-")
  return TAG.test(t) ? t.toLowerCase() : undefined
}

/**
 * Reads an Accept-Language header into tags, best first (by `q`, then header order). Reads at most 1000 characters and
 * `maxRanges` ranges, ignores `*`, anything that is not a tag and `q=0`. Never throws.
 * @param header - The raw header value. Anything that is not a string gives an empty list.
 * @param maxRanges - The most ranges to read from the header.
 * @defaultValue 20
 * @returns Lower-case tags, best first. Use them as the `requested` list of {@link matchLocale}.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * parseAcceptLanguage("fr-CA, fr;q=0.8, en;q=0.5") // ["fr-ca", "fr", "en"]
 * ```
 */
export function parseAcceptLanguage(header: unknown, maxRanges = 20): string[] {
  if (typeof header !== "string") return []
  const ranges: { tag: string; q: number }[] = []
  for (const part of header.slice(0, MAX_HEADER).split(",")) {
    if (ranges.length >= maxRanges) break
    const [rawTag, ...params] = part.split(";")
    const tag = canonicalTag(rawTag)
    if (tag === undefined) continue
    let q = 1
    for (const param of params) {
      const m = /^\s*q\s*=\s*(\d(?:\.\d{0,3})?)\s*$/i.exec(param)
      if (m?.[1] !== undefined) q = Number(m[1])
    }
    if (q > 0 && q <= 1) ranges.push({ tag, q })
  }
  // The sort is stable, so equal weights keep header order.
  ranges.sort((a, b) => b.q - a.q)
  return ranges.map((r) => r.tag)
}

/**
 * How a locale was chosen. `exact` is the requested tag, `fallback` an explicit fallback, `language` a truncated tag
 * and `default` the default locale.
 */
export type LocaleMatch = "exact" | "fallback" | "language" | "default"

/** Options for {@link matchLocale}. */
export interface MatchOptions {
  /** The locale returned when nothing requested is supported. */
  readonly defaultLocale: string
  /**
   * Explicit chains that beat truncation, for example `{ "es-mx": ["es-419"] }`. Keys are lower-case.
   * @defaultValue undefined, so only truncation applies.
   */
  readonly fallbacks?: Readonly<Record<string, readonly string[]>>
}

/** Candidate locales for one requested tag, best first: the tag, its explicit fallbacks, then its truncations. */
function chain(
  tag: string,
  fallbacks: MatchOptions["fallbacks"],
): { locale: string | undefined; via: LocaleMatch }[] {
  const out: { locale: string | undefined; via: LocaleMatch }[] = [{ locale: tag, via: "exact" }]
  // A fallback that is not a language tag has no locale, so it matches nothing.
  fallbacks?.[tag]?.forEach((f) => out.push({ locale: canonicalTag(f), via: "fallback" }))
  for (const dash of [...tag.matchAll(/-/g)].reverse())
    out.push({ locale: tag.slice(0, dash.index), via: "language" })
  return out
}

/**
 * Picks the locale to use: for each requested tag in order, the tag itself, its explicit fallbacks, then the tag with
 * trailing subtags removed (RFC 4647 lookup); otherwise the default. `supported` keeps its original spelling.
 * @param requested - Preferred tags, best first, for example from {@link parseAcceptLanguage}. Invalid tags are skipped.
 * @param supported - The locales you have text for. The returned locale uses this spelling.
 * @param options - The default locale and optional explicit fallbacks.
 * @returns The chosen locale and how it was chosen.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * matchLocale(["fr-ca", "en"], ["en", "fr"], { defaultLocale: "en" })
 * // { locale: "fr", via: "language" }
 * ```
 */
export function matchLocale(
  requested: readonly string[],
  supported: readonly string[],
  options: MatchOptions,
): {
  /** The chosen locale, spelled as in `supported`, or the default locale. */
  locale: string
  /** How the locale was chosen. */
  via: LocaleMatch
} {
  const byLower = new Map<string | undefined, string>()
  for (const s of supported) {
    const c = canonicalTag(s)
    if (c !== undefined) byLower.set(c, s)
  }
  for (const raw of requested) {
    const tag = canonicalTag(raw)
    if (tag === undefined) continue
    for (const candidate of chain(tag, ownView(options).fallbacks)) {
      const hit = byLower.get(candidate.locale)
      if (hit !== undefined) return { locale: hit, via: candidate.via }
    }
  }
  return { locale: options.defaultLocale, via: "default" }
}

/** Options for {@link createMessageResolver}. */
export interface MessageResolverOptions {
  /** Text by message id then locale. Include translations of the troubleshooting ids too. */
  readonly messages: MessageCatalog
  /** Used when none of the requested languages has text. Required, so a fallback always exists. */
  readonly defaultLocale: string
  /**
   * Explicit locale fallback chains, passed to {@link matchLocale}.
   * @defaultValue undefined, so only truncation applies.
   */
  readonly fallbacks?: MatchOptions["fallbacks"]
  /**
   * Definitions whose English text is the last resort for their ids.
   * @defaultValue undefined, so an id missing from `messages` has no text.
   */
  readonly definitions?: readonly ErrorDefinition[]
  /**
   * Replaces the built-in `{name}` and `{$name}` interpolation, for example with your MessageFormat 2 formatter. A throw falls back to the built-in.
   * @defaultValue undefined, so the built-in interpolation runs.
   */
  readonly format?: (
    text: string,
    values: Readonly<Record<string, string | number | boolean>>,
    locale: string,
  ) => string
}

/** What one reader asks for: their languages and any extra interpolation values. */
export interface ResolveRequest {
  /**
   * Preferred locales, best first.
   * @defaultValue undefined, so `acceptLanguage` is read, then the default locale applies.
   */
  readonly locales?: readonly string[]
  /** An Accept-Language header; used when `locales` is not given.
   * @defaultValue undefined
   */
  readonly acceptLanguage?: string
  /**
   * Extra or overriding interpolation values.
   * @defaultValue undefined, so only the error's own public parameters are used.
   */
  readonly values?: Readonly<Record<string, string | number | boolean>>
}

/** The result of {@link MessageResolver.resolve}: the reader's message, its locale, and optional help and field messages. */
export interface ResolvedMessage {
  /** The message id of the error. */
  readonly messageId: string
  /** The interpolated text in the chosen locale, or the error's own public message when no text was found. */
  readonly message: string
  /** The locale `message` is in, or `"und"` when the text is the definition's English default. */
  readonly locale: string
  /** How the text was found: a locale match, `definition` for the English default, or `error` for the error's own message. */
  readonly via: LocaleMatch | "definition" | "error"
  /** The next step for the reader. Present when the error has troubleshooting. */
  readonly troubleshooting?: {
    /** The troubleshooting message id. */
    readonly id: string
    /** What the reader should do. */
    readonly action: TroubleshootingAction
    /** The help text, when the catalog or a definition has it for this id. */
    readonly text?: string
    /** The locale of `text`, or `"und"` for a definition's English default. */
    readonly locale?: string
  }
  /** Field paths for a validation error, so the client can place messages by the fields. */
  readonly fields?: readonly FieldProblem[]
}

/** One failing field: where it is, what is wrong and its message id. */
export interface FieldProblem extends PublicFieldProblem {
  /** `validation.<code>`, the key translators use for this problem. */
  readonly messageId: string
  /** The interpolated text. Set only by {@link MessageResolver.resolve}, and only when text for `messageId` exists. */
  readonly message?: string
}

function interpolate(
  text: string,
  values: Readonly<Record<string, string | number | boolean>>,
): string {
  return text.replace(TOKEN, (whole, name: string | undefined) => {
    if (name === undefined) return whole[0] as string
    const v = Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined
    return v === undefined ? whole : String(v)
  })
}

function scalarValues(source: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = Object.create(null)
  if (typeof source !== "object" || source === null) return out
  for (const key of Object.keys(source)) {
    const v = described(Object.getOwnPropertyDescriptor(source, key), "value")
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[key] = v
  }
  return out
}

/**
 * The failing fields of a validation error: paths, codes and message ids, with no translation.
 * @param error - A normalized error whose public data holds `fields`.
 * @returns One problem per field, or undefined when the error has none.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const problems = fieldProblems(error)
 * problems?.map((p) => p.path.join("."))
 * ```
 */
export function fieldProblems(error: NormalizedError): readonly FieldProblem[] | undefined {
  return ownView(error.public).fields?.map((field) => ({
    path: field.path,
    code: field.code,
    messageId: `validation.${field.code}`,
  }))
}

/**
 * `{ "address.0.street": "Enter a street" }`: field messages by dotted path, for `setCustomValidity` or an error summary.
 * The first message for a path wins. Fields without a message or a path are skipped.
 * @param fields - The `fields` of a {@link ResolvedMessage}, or undefined.
 * @returns Messages by dotted path. Empty when there is nothing to show.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const resolved = resolver.resolve(error, { locales: ["fr"] })
 * const byField = fieldMessageMap(resolved.fields)
 * ```
 */
export function fieldMessageMap(
  fields: readonly FieldProblem[] | undefined,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null)
  fields?.forEach((each) => {
    const f = ownView(each)
    if (f.message !== undefined && f.path.length > 0) out[f.path.join(".")] ??= f.message
  })
  return out
}

/**
 * Merges catalogs; later ones win per id and locale. The id `__proto__` is skipped.
 * @param catalogs - The catalogs to merge, in order.
 * @returns A new catalog. The inputs are not changed.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const all = mergeCatalogs(baseCatalog, { "orders.not_found": { en: "No such order." } })
 * ```
 */
export function mergeCatalogs(...catalogs: readonly MessageCatalog[]): MessageCatalog {
  const out: Record<string, Record<string, string>> = Object.create(null)
  for (const c of catalogs)
    for (const id of Object.keys(c)) {
      if (id === "__proto__") continue
      out[id] = { ...(out[id] ?? {}), ...(c[id] ?? {}) }
    }
  return out
}

/** Looks up text and builds localized messages for errors. Create one with {@link createMessageResolver}. */
export interface MessageResolver {
  /** The contract version. */
  readonly contract: 1
  /** Every locale that has text in the catalog, lower-case. */
  readonly supportedLocales: readonly string[]
  /** Text for one id: the catalog in the best locale, then the default locale, then the definition's English. */
  text(
    messageId: string,
    request?: ResolveRequest,
  ):
    | {
        /** The interpolated text. */
        text: string
        /** The locale of `text`, or `"und"` for a definition's English default. */
        locale: string
        /** How the text was found. */
        via: ResolvedMessage["via"]
      }
    | undefined
  /** Message and troubleshooting for an error, in the reader's best language. Never throws and never returns empty text. */
  resolve(error: NormalizedError, request?: ResolveRequest): ResolvedMessage
}

/**
 * Builds a {@link MessageResolver} from a catalog, a default locale and optional definitions. Text comes from the
 * best matching locale, then the default locale, then a definition's English text.
 * @param options - The catalog, the default locale and optional fallbacks, definitions and formatter.
 * @returns A resolver. It holds a copy of the catalog taken when it is created.
 * @throws TypeError When `defaultLocale` is not a language tag.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createMessageResolver, fromLocaleMaps } from "@maverickcer/error-cap"
 *
 * const resolver = createMessageResolver({
 *   messages: fromLocaleMaps({ en: { "orders.not_found": "No order {id}." } }),
 *   defaultLocale: "en",
 * })
 * resolver.text("orders.not_found", { values: { id: 7 } })?.text // "No order 7."
 * ```
 */
export function createMessageResolver(options: MessageResolverOptions): MessageResolver {
  options = ownView(options)
  const defaultLocale = canonicalTag(options.defaultLocale)
  if (defaultLocale === undefined)
    throw new TypeError('defaultLocale must be a language tag such as "en".')
  const locales = new Set<string>()
  const catalog = new Map<string | undefined, Map<string, string>>()
  for (const id of Object.keys(options.messages)) {
    const byLocale = options.messages[id]
    if (byLocale === undefined) continue
    const entry = new Map<string, string>()
    for (const locale of Object.keys(byLocale)) {
      const tag = canonicalTag(locale)
      const text = byLocale[locale]
      if (tag === undefined || typeof text !== "string" || text === "") continue
      entry.set(tag, text)
      locales.add(tag)
    }
    catalog.set(id, entry)
  }
  const defaults = new Map<string | undefined, string>()
  options.definitions?.forEach((each) => {
    const d = ownView(each)
    defaults.set(d.messageId, d.publicMessage)
    if (d.troubleshooting !== undefined) defaults.set(d.troubleshooting.id, d.troubleshooting.text)
  })
  const supported = [...locales]

  const textFor = (
    id: string | undefined,
    requested: readonly string[],
  ): { text: string; locale: string; via: ResolvedMessage["via"] } | undefined => {
    const entry = catalog.get(id)
    if (entry !== undefined) {
      const have = [...entry.keys()]
      const match = matchLocale(requested, have, {
        defaultLocale,
        ...(options.fallbacks ? { fallbacks: options.fallbacks } : {}),
      })
      // The match is a locale this id has, or the default locale when none fits.
      const text = entry.get(match.locale)
      if (text !== undefined) return { text, locale: match.locale, via: match.via }
    }
    const fallback = defaults.get(id)
    return fallback === undefined ? undefined : { text: fallback, locale: "und", via: "definition" }
  }
  const render = (
    text: string,
    values: Readonly<Record<string, string | number | boolean>>,
    locale: string,
  ): string => {
    try {
      return (options.format ?? interpolate)(text, values, locale)
    } catch {
      return interpolate(text, values)
    }
  }
  const requestedOf = (request: ResolveRequest | undefined): readonly string[] =>
    ownView(request)?.locales ?? parseAcceptLanguage(ownView(request)?.acceptLanguage)

  return {
    contract: 1,
    supportedLocales: Object.freeze(supported),
    text(messageId, request) {
      const found = textFor(messageId, requestedOf(request))
      if (found === undefined) return undefined
      return {
        ...found,
        text: render(found.text, { ...(ownView(request)?.values ?? {}) }, found.locale),
      }
    },
    resolve(error, request) {
      error = ownView({ ...error, public: ownView(error.public) } as NormalizedError)
      const requested = requestedOf(request)
      const values = {
        ...scalarValues(error.public.parameters),
        ...(ownView(request)?.values ?? {}),
      }
      const found = textFor(error.public.messageId, requested)
      const message =
        found === undefined ? error.public.message : render(found.text, values, found.locale)
      const t = error.public.troubleshooting
      const help = t === undefined ? undefined : textFor(t.id, requested)
      const fields = fieldProblems(error)?.map((problem): FieldProblem => {
        const text = textFor(problem.messageId, requested)
        if (text === undefined) return problem
        return { ...problem, message: render(text.text, values, text.locale) }
      })
      return {
        messageId: error.public.messageId,
        message,
        locale: found?.locale ?? "und",
        via: found?.via ?? "error",
        ...(t !== undefined
          ? {
              troubleshooting: {
                id: t.id,
                action: t.action,
                ...(help !== undefined
                  ? { text: render(help.text, values, help.locale), locale: help.locale }
                  : {}),
              },
            }
          : {}),
        ...(fields !== undefined ? { fields } : {}),
      }
    },
  }
}
