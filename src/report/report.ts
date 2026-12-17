import { ownView, ownRead } from "../built/index.js"
import {
  coreErrors,
  defineError,
  DefinitionRegistry,
  type DefinitionSource,
  type ErrorDefinition,
} from "../definitions/index.js"
import { placeholderNames } from "../fill/index.js"
import { canonicalTag, type MessageCatalog } from "../messages/index.js"
import type {
  DeprecationInfo,
  ParameterSpec,
  RetryMetadata,
  TroubleshootingAction,
} from "../types/index.js"

/** One error in a published report: the definition fields a reader, a translator or a CI check needs. */
export interface ErrorReportEntry {
  /** The error code, namespace and code joined by a dot, for example `ORDERS.NOT_FOUND`. */
  readonly code: string
  /** The definition version; a changed meaning gets a new version. */
  readonly version: number
  /** The error category, for example `not-found`. */
  readonly category: string
  /** The key translators use to find the message text. */
  readonly messageId: string
  /** A short stable name for the error, when the definition has one. */
  readonly alias?: string
  /** The log level of the definition. */
  readonly level: string
  /** Dashboard groups, formatted `package` or `package:feature`. */
  readonly groups: readonly string[]
  /** The public message in the default language. */
  readonly message: string
  /** What the reader can do next, or null when the definition gives no advice. */
  readonly troubleshooting: {
    /** The key translators use to find the troubleshooting text. */
    readonly id: string
    /** The kind of step the reader takes. */
    readonly action: TroubleshootingAction
    /** The troubleshooting text in the default language. */
    readonly text: string
  } | null
  /** True when the reader can fix it themselves, for example by correcting a field. */
  readonly userFixable: boolean
  /** Whether and how a caller may retry. */
  readonly retry: RetryMetadata
  /** The declared public parameters. Their names are the placeholders the message texts may use. */
  readonly parameters: Readonly<Record<string, ParameterSpec>>
  /** Where the error may be shown. */
  readonly surfaces: readonly string[]
  /** The team or person who owns the error, when set. */
  readonly owner?: string
  /** A note on when the error happens, when set. */
  readonly context?: string
  /** What a developer does to fix it; server side only. */
  readonly developerFix?: string
  /** The template for `diagnostics.message`. */
  readonly developerMessage?: string
  /** `"maintainer"` for an error that publishes no values. Absent for a user error. */
  readonly audience?: "maintainer"
  /** A page title. */
  readonly title?: string
  /** A one-paragraph summary. */
  readonly summary?: string
  /** The first package version that emits the error. */
  readonly since?: string
  /** The HTTP status the owner suggests. */
  readonly httpStatus?: number
  /** A link to the documentation for this error, when set. */
  readonly docs?: string
  /** Present when the definition is deprecated. */
  readonly deprecated?: DeprecationInfo
  /** When set, only these diagnostic metadata keys are kept. */
  readonly diagnosticMetadataKeys?: readonly string[]
}

/** The list of every error one package declares, in a form you can commit, diff and publish. */
export interface ErrorReport {
  /** The package name the errors belong to. */
  readonly package: string
  /** The package version, when the report was given one. */
  readonly version?: string
  /** The errors, sorted by code and then version. */
  readonly errors: readonly ErrorReportEntry[]
}

/** Input for `createErrorReport`. */
export interface ErrorReportOptions {
  /** The package name written into the report. */
  readonly package: string
  /**
   * The package version written into the report.
   * @defaultValue undefined, so the report has no version field.
   */
  readonly version?: string
  /** The definitions or catalogs to list. Two definitions with the same code and version throw. */
  readonly sources: readonly DefinitionSource[]
  /**
   * Leave out the CORE errors every normalizer knows.
   * @defaultValue false
   */
  readonly omitCore?: boolean
}

/** `count: integer, note: text` for a table cell. */
export function parameterList(parameters: Readonly<Record<string, ParameterSpec>>): string {
  return Object.entries(parameters)
    .map(([name, spec]) => `${name}: ${spec.type}`)
    .join(", ")
}

function flatten(sources: readonly DefinitionSource[]): ErrorDefinition[] {
  const registry = new DefinitionRegistry(sources) // throws on duplicates
  void registry
  const out: ErrorDefinition[] = []
  for (const s of sources) {
    const listed = ownRead(s, "definitions") as readonly ErrorDefinition[] | undefined
    if (listed === undefined) out.push(s as ErrorDefinition)
    else out.push(...listed)
  }
  return out
}

/**
 * Lists every error a package declares. The output has no timestamps and is sorted by code and version, so
 * regenerating it gives the same bytes. Commit it and compare with `reportDrift`.
 *
 * @param options - The package name, optional version, the definition sources and whether to omit CORE errors.
 * @returns A frozen report with one entry per definition.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.
 * @example
 * ```ts
 * import { createErrorReport, defineError } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
  namespace: "ORDERS",
  code: "NOT_FOUND",
  category: "not-found",
  publicMessage: "We could not find that order.",
})
 * const report = createErrorReport({ package: "orders", sources: [orderMissing] })
 * console.log(report.errors.map((e) => e.code))
 * ```
 */
export function createErrorReport(options: ErrorReportOptions): ErrorReport {
  options = ownView(options)
  const listed = flatten(options.sources)
  if (options.omitCore !== true) listed.push(...Object.values(coreErrors))
  const definitions = [...new Set(listed)]
  definitions.sort((a, b) =>
    a.identity.code < b.identity.code
      ? -1
      : a.identity.code > b.identity.code
        ? 1
        : a.identity.version - b.identity.version,
  )
  const errors = definitions
    .map((each) => ownView(each))
    .map((d): ErrorReportEntry => ({
      code: d.identity.code,
      version: d.identity.version,
      category: d.category,
      messageId: d.messageId,
      ...(d.alias !== undefined ? { alias: d.alias } : {}),
      level: d.level,
      groups: d.groups,
      message: d.publicMessage,
      troubleshooting:
        d.troubleshooting === undefined
          ? null
          : {
              id: d.troubleshooting.id,
              action: d.troubleshooting.action,
              text: d.troubleshooting.text,
            },
      userFixable:
        d.troubleshooting?.action === "fix-input" ||
        d.troubleshooting?.action === "use-another-method",
      retry: d.retry,
      parameters: d.parameters,
      surfaces: d.surfaces,
      ...(d.owner !== undefined ? { owner: d.owner } : {}),
      ...(d.context !== undefined ? { context: d.context } : {}),
      ...(d.developerFix !== undefined ? { developerFix: d.developerFix } : {}),
      ...(d.developerMessage !== undefined ? { developerMessage: d.developerMessage } : {}),
      ...(d.audience === "maintainer" ? { audience: "maintainer" as const } : {}),
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.summary !== undefined ? { summary: d.summary } : {}),
      ...(d.since !== undefined ? { since: d.since } : {}),
      ...(d.httpStatus !== undefined ? { httpStatus: d.httpStatus } : {}),
      ...(d.docs !== undefined ? { docs: d.docs } : {}),
      ...(d.deprecated !== undefined ? { deprecated: d.deprecated } : {}),
      ...(d.diagnosticMetadataKeys !== undefined
        ? { diagnosticMetadataKeys: d.diagnosticMetadataKeys }
        : {}),
    }))
  return Object.freeze({
    package: options.package,
    ...(options.version !== undefined ? { version: options.version } : {}),
    errors: Object.freeze(errors),
  })
}

/** Escapes text for a line or a table cell of Markdown: line breaks become a space and every Markdown or HTML character is escaped. */
export const markdownText = (text: string): string =>
  text.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, " ").replace(/[\\`*_{}[\]<>|]/g, (c) => `\\${c}`)

const cell = markdownText

/**
 * Renders a report as one Markdown table, one row per error, for a docs folder. Pipes and newlines in cells are
 * escaped so the table stays valid.
 *
 * @param report - The report to render.
 * @returns The Markdown text, ending in a newline.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createErrorReport, renderErrorReportMarkdown } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const markdown = renderErrorReportMarkdown(report)
 * ```
 */
export function renderErrorReportMarkdown(report: ErrorReport): string {
  report = ownView(report)
  const lines = [
    `# Errors of ${cell(report.package)}${report.version !== undefined ? ` ${cell(report.version)}` : ""}`,
    "",
    "Generated from the package's error definitions. Do not edit by hand.",
    "",
    "| Code | Level | Category | Message id | Message | What the reader can do | What the developer does | Fixable by reader | Retry | Parameters | Surfaces |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ]
  for (const each of report.errors) {
    const e = ownView(each)
    const help =
      e.troubleshooting === null
        ? "nothing"
        : `${e.troubleshooting.action}: ${e.troubleshooting.text}`
    lines.push(
      `| ${cell(e.code)}${e.deprecated ? " (deprecated)" : ""} | ${e.level} | ${e.category} | ${cell(e.messageId)} | ${cell(e.message)} | ${cell(help)} | ${cell(e.developerFix ?? "")} | ${e.userFixable ? "yes" : "no"} | ${String(e.retry.retryable)} | ${cell(parameterList(e.parameters))} | ${e.surfaces.join(", ")} |`,
    )
  }
  return `${lines.join("\n")}\n`
}

/**
 * Builds the default-language catalog for a set of definitions: message text and troubleshooting text, keyed by id.
 * Hand it to translators as the source to copy from.
 *
 * @param sources - The definitions or catalogs to read.
 * @param locale - The language tag the texts are written in.
 * @returns A catalog mapping each message id and troubleshooting id to its text in `locale`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.
 * @example
 * ```ts
 * import { buildDefaultCatalog, defineError } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
  namespace: "ORDERS",
  code: "NOT_FOUND",
  category: "not-found",
  publicMessage: "We could not find that order.",
})
 * const catalog = buildDefaultCatalog([orderMissing], "en")
 * ```
 */
export function buildDefaultCatalog(
  sources: readonly DefinitionSource[],
  locale = "en",
): MessageCatalog {
  const tag = canonicalTag(locale)
  if (tag === undefined) throw new TypeError("locale must be a language tag.")
  const out: Record<string, Record<string, string>> = Object.create(null)
  for (const each of flatten(sources)) {
    const d = ownView(each)
    out[d.messageId] = { [tag]: d.publicMessage }
    if (d.troubleshooting !== undefined)
      out[d.troubleshooting.id] = { [tag]: d.troubleshooting.text }
  }
  return out
}

/** One gap or mistake that `verifyCatalog` found in a message catalog. */
export interface CatalogProblem {
  /** What is wrong with the id. */
  readonly kind:
    | "missing-developer-fix"
    | "missing-translation"
    | "missing-default"
    | "undeclared-placeholder"
    | "unknown-id"
    | "duplicate-id"
  /** The message id or troubleshooting id the problem concerns. */
  readonly messageId: string
  /** The language tag the problem concerns, when it is about one language. */
  readonly locale?: string
  /** Extra detail: the placeholder name, or the two codes that share an id. */
  readonly detail?: string
}

/** Input for `verifyCatalog`. */
export interface VerifyCatalogOptions {
  /** The definitions or catalogs whose ids the messages must cover. */
  readonly definitions: readonly DefinitionSource[]
  /** The translated texts to check, by id and language tag. */
  readonly messages: MessageCatalog
  /** The language every id must have text in. Throws when it is not a language tag. */
  readonly defaultLocale: string
  /**
   * Every locale that must have text for every id, besides the default locale.
   * @defaultValue undefined, so only the default locale is required.
   */
  readonly locales?: readonly string[]
  /**
   * Also require `developerFix` on every definition whose troubleshooting action is not `fix-input`.
   * @defaultValue false
   */
  readonly requireDeveloperFix?: boolean
}

type FlatDefinition = ReturnType<typeof flatten>[number]

function lacksDeveloperFix(d: FlatDefinition, required: boolean): boolean {
  return required && d.developerFix === undefined && d.troubleshooting?.action !== "fix-input"
}

function textByLocale(texts: Readonly<Record<string, string>> | undefined): Map<string, string> {
  const byLocale = new Map<string, string>()
  for (const [locale, text] of Object.entries(texts ?? {})) {
    const tag = canonicalTag(locale)
    if (tag !== undefined) byLocale.set(tag, text)
  }
  return byLocale
}

/** Reports missing languages and placeholders the definition does not declare for one message or troubleshooting id. */
function checkId(
  id: string,
  d: FlatDefinition,
  required: ReadonlySet<string>,
  defaultLocale: string,
  messages: MessageCatalog,
  problems: CatalogProblem[],
): void {
  const byLocale = textByLocale(messages[id])
  for (const locale of required) {
    if (!byLocale.has(locale))
      problems.push({
        kind: locale === defaultLocale ? "missing-default" : "missing-translation",
        messageId: id,
        locale,
      })
  }
  for (const [locale, text] of byLocale) {
    for (const name of placeholderNames(text)) {
      if (!Object.hasOwn(d.parameters, name))
        problems.push({ kind: "undeclared-placeholder", messageId: id, locale, detail: name })
    }
  }
}

/**
 * Checks that every error a package declares can be shown in every supported language: text exists for each message
 * id and troubleshooting id, placeholders are declared parameters, and ids are not shared by two errors. Returns the
 * problems; an empty list means complete. Run it in the package's tests.
 *
 * @param options - The definitions, the messages to check, the default locale and the extra locales to require.
 * @returns `ok` is true when `problems` is empty.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `defaultLocale` is not a language tag.
 * @example
 * ```ts
 * import { defineError, verifyCatalog } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
  namespace: "ORDERS",
  code: "NOT_FOUND",
  category: "not-found",
  publicMessage: "We could not find that order.",
})
 * const { ok, problems } = verifyCatalog({
 *   definitions: [orderMissing],
 *   messages: { "orders.not_found": { en: "We could not find that order." } },
 *   defaultLocale: "en",
 * })
 * ```
 */
export function verifyCatalog(options: VerifyCatalogOptions): {
  /** True when no problem was found. */
  readonly ok: boolean
  /** Every problem found; empty when `ok` is true. */
  readonly problems: readonly CatalogProblem[]
} {
  options = ownView(options)
  const problems: CatalogProblem[] = []
  const defaultLocale = canonicalTag(options.defaultLocale)
  if (defaultLocale === undefined) throw new TypeError("defaultLocale must be a language tag.")
  const required = new Set([
    defaultLocale,
    ...(options.locales?.map((l) => canonicalTag(l)).filter((l): l is string => l !== undefined) ??
      []),
  ])
  const owners = new Map<string, string>()
  for (const each of flatten(options.definitions)) {
    const d = ownView(each)
    if (lacksDeveloperFix(d, options.requireDeveloperFix === true))
      problems.push({ kind: "missing-developer-fix", messageId: d.messageId })
    const ids = [d.messageId, ...(d.troubleshooting !== undefined ? [d.troubleshooting.id] : [])]
    for (const id of ids) {
      const owner = owners.get(id)
      if (owner !== undefined && owner !== d.identity.code)
        problems.push({
          kind: "duplicate-id",
          messageId: id,
          detail: `${owner} and ${d.identity.code}`,
        })
      owners.set(id, d.identity.code)
      checkId(id, d, required, defaultLocale, options.messages, problems)
    }
  }
  for (const id of Object.keys(options.messages))
    if (!owners.has(id)) problems.push({ kind: "unknown-id", messageId: id })
  return { ok: problems.length === 0, problems }
}

/**
 * Combines the reports of several packages into one list for an app. Identical entries, such as the CORE errors every
 * package carries, are kept once. A code and version declared differently, or a message id used by two codes, throws.
 *
 * @param name - The package name written into the merged report.
 * @param reports - The reports to combine.
 * @returns A frozen report sorted by code and version, with no version field.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError on a conflict.
 * @example
 * ```ts
 * import { createErrorReport, mergeReports } from "@maverickcer/error-cap"
 *
 * const orders = createErrorReport({ package: "orders", sources: [] })
 * const billing = createErrorReport({ package: "billing", sources: [] })
 * const all = mergeReports("my-app", orders, billing)
 * ```
 */
export function mergeReports(name: string, ...reports: readonly ErrorReport[]): ErrorReport {
  const seen = new Map<string, string>()
  const ids = new Map<string, string>()
  const errors: ErrorReportEntry[] = []
  for (const r of reports) {
    for (const each of r.errors) {
      const e = ownView(each)
      const key = `${e.code}@${e.version}`
      if (seen.has(key)) {
        // Every package carries the same CORE entries; identical ones are merged, different ones are a conflict.
        const prior = errors.find((x) => x.code === e.code && x.version === e.version)
        if (JSON.stringify(prior) === JSON.stringify(e)) continue
        throw new TypeError(`${key} is declared differently by ${seen.get(key)} and ${r.package}.`)
      }
      const owner = ids.get(e.messageId)
      if (owner !== undefined && owner !== e.code)
        throw new TypeError(`Message id "${e.messageId}" is used by ${owner} and ${e.code}.`)
      seen.set(key, r.package)
      ids.set(e.messageId, e.code)
      errors.push(each)
    }
  }
  errors.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.version - b.version))
  return Object.freeze({ package: name, errors: Object.freeze(errors) })
}

/**
 * Builds the default-language catalog from a published report, so an app can translate a package's errors without
 * importing the package.
 *
 * @param report - The report to read.
 * @param locale - The language tag the report's texts are written in.
 * @returns A catalog mapping each message id and troubleshooting id to its text in `locale`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.
 * @example
 * ```ts
 * import { catalogFromReport, createErrorReport } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const catalog = catalogFromReport(report, "en")
 * ```
 */
export function catalogFromReport(report: ErrorReport, locale = "en"): MessageCatalog {
  const tag = canonicalTag(locale)
  if (tag === undefined) throw new TypeError("locale must be a language tag.")
  const out: Record<string, Record<string, string>> = Object.create(null)
  for (const each of report.errors) {
    const e = ownView(each)
    out[e.messageId] = { [tag]: e.message }
    if (e.troubleshooting !== null) out[e.troubleshooting.id] = { [tag]: e.troubleshooting.text }
  }
  return out
}

/**
 * Rebuilds definitions from a published report, so an app can recognize a package's errors without importing the
 * package. The result goes to a normalizer's `definitions` option.
 *
 * @param report - The report to read.
 * @returns One definition per entry, in report order.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when an entry is not a valid definition.
 * @example
 * ```ts
 * import { createErrorReport, createNormalizer, definitionsFromReport } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const normalizer = createNormalizer({ definitions: definitionsFromReport(report) })
 * ```
 */
export function definitionsFromReport(report: ErrorReport): readonly ErrorDefinition[] {
  // A normalizer registers the CORE errors itself, so rebuilding them would declare each one twice.
  const core = new Set(Object.values(coreErrors).map((d) => d.identity.code))
  return report.errors
    .filter((e) => !core.has(e.code as never))
    .map((e) => {
      const dot = e.code.indexOf(".")
      // What is left are the optional fields, each present only when the report has it.
      const {
        code,
        version,
        category,
        messageId,
        level,
        groups,
        message,
        troubleshooting,
        retry,
        parameters,
        surfaces,
        ...optional
      } = ownView(e)
      return defineError({
        ...optional,
        namespace: code.slice(0, dot),
        code: code.slice(dot + 1),
        version,
        category: category as never,
        publicMessage: message,
        messageId,
        level: level as never,
        groups,
        troubleshooting:
          troubleshooting === null
            ? null
            : {
                id: troubleshooting.id,
                text: troubleshooting.text,
                action: troubleshooting.action,
              },
        retry,
        parameters,
        surfaces: surfaces as never,
      })
    })
}

/**
 * Lists the differences between a committed report and a freshly generated one. An empty list means they match. Fail
 * CI when it is not empty so the committed report never goes stale.
 *
 * @param committed - The report checked into the repository.
 * @param generated - The report made from the current definitions.
 * @returns Sorted lines such as `added ORDERS.NOT_FOUND@1`, `changed ...` or `removed ...`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createErrorReport, reportDrift } from "@maverickcer/error-cap"
 *
 * const committed = createErrorReport({ package: "orders", sources: [] })
 * const generated = createErrorReport({ package: "orders", sources: [] })
 * const drift = reportDrift(committed, generated)
 * ```
 */
export function reportDrift(committed: ErrorReport, generated: ErrorReport): readonly string[] {
  const key = (e: ErrorReportEntry): string => `${e.code}@${e.version}`
  const a = new Map(committed.errors.map((e) => [key(e), JSON.stringify(e)]))
  const b = new Map(generated.errors.map((e) => [key(e), JSON.stringify(e)]))
  const out: string[] = []
  for (const [k, v] of b) {
    if (!a.has(k)) out.push(`added ${k}`)
    else if (a.get(k) !== v) out.push(`changed ${k}`)
  }
  for (const k of a.keys()) if (!b.has(k)) out.push(`removed ${k}`)
  return out.sort()
}
