import { isBuiltError, markBuilt, described, ownView, define, ownRead } from "../built/index.js"
import { parseContext } from "../context/index.js"
import {
  CORE_UNKNOWN,
  isGroup,
  isValidRetry,
  MAX_GROUPS,
  type ErrorDefinition,
  type ErrorInit,
} from "../definitions/index.js"
import { fillPlaceholders } from "../fill/index.js"
import { resolveLimits } from "../limits/index.js"
import {
  definitionPublicData,
  pickFields,
  pickParameters,
  type ShownValues,
} from "../public-data/index.js"
import { DEFAULT_REDACTION, containsSecret, type RedactionPolicy } from "../redaction/index.js"
import {
  Collector,
  cleanString,
  newPass,
  readInheritedString,
  toJsonRecord,
  type Pass,
} from "../safe/index.js"
import type {
  DiagnosticErrorData,
  ErrorContext,
  JsonValue,
  NormalizedError,
  ResourceLimits,
  RetryMetadata,
} from "../types/index.js"

const SCHEMA_VERSION = 1
const THROWN_TYPE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/
const ORIGINAL_CODE = /^[A-Za-z0-9_.:-]{1,64}$/

/** What the small builder takes besides the definition and the occurrence's `ErrorInit`. */
export interface BuildOptions {
  readonly context?: ErrorContext | undefined
  readonly groups?: readonly string[] | undefined
  readonly redaction?: RedactionPolicy | undefined
  readonly limits?: Partial<ResourceLimits> | undefined
  /** "authored" (the default) builds the diagnostics block; "off" builds none. */
  readonly diagnostics?: "authored" | "off" | undefined
  /** A code the error was known by elsewhere, kept in `diagnostics.originalCode` when it has the shape of one. */
  readonly originalCode?: string
  /** A thrown value of which only the type name and `code` are kept. */
  readonly thrown?: unknown
}

/** The builder's options among a caller's own, so nothing else a caller passed reaches the builder. */
export function builderOptions(given: BuildOptions): BuildOptions {
  const { context, groups, redaction, limits, diagnostics } = ownView(given)
  return ownView({ context, groups, redaction, limits, diagnostics })
}

/** The type name of a thrown value, in the grammar of `diagnostics.thrownType`. */
function thrownTypeOf(value: unknown, policy: RedactionPolicy): string {
  if (value === null) return "null"
  if (typeof value !== "object") return typeof value
  const name = readInheritedString(value, "name")
  if (name !== undefined && THROWN_TYPE.test(name) && !containsSecret(name, policy)) return name
  const own = (key: string): unknown =>
    described(Reflect.getOwnPropertyDescriptor(value, key), "value")
  return typeof own("message") === "string" || typeof own("stack") === "string" ? "Error" : "object"
}

/** The own `code` of a thrown value, when it has the shape of one. */
function thrownCodeOf(value: unknown): string | undefined {
  // A function's `code` is not read: it is the function's own, not a thrown value's.
  if (typeof value !== "object") return undefined
  try {
    // `null` throws here.
    const code = described(Reflect.getOwnPropertyDescriptor(value as object, "code"), "value")
    const text = typeof code === "string" || typeof code === "number" ? String(code) : undefined
    // A missing text reads as the word "undefined", which has the shape of a code and is returned as it is: missing.
    if (ORIGINAL_CODE.test(String(text))) return text
  } catch {
    // Nothing here can be read.
  }
  return undefined
}

/** Copies the three retry fields, so nothing else a caller put there travels with the error. */
function retryFields(given: RetryMetadata): RetryMetadata {
  const { retryable, retryAfterMs, reason } = ownView(given)
  return Object.freeze({
    retryable,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(reason !== undefined ? { reason } : {}),
  })
}

function unknownOf(thrown: unknown, pass: Pass, c: Collector, off: boolean): NormalizedError {
  if (isBuiltError(thrown)) return thrown
  const diagnostics: DiagnosticErrorData | undefined = off
    ? undefined
    : Object.freeze({
        thrownType: thrownTypeOf(thrown, pass.policy),
        ...(thrownCodeOf(thrown) !== undefined
          ? {
              originalCode: cleanString(
                thrownCodeOf(thrown) as string,
                pass,
                c,
                "diagnostics.originalCode",
              ),
            }
          : {}),
      })
  return assemble(CORE_UNKNOWN, {}, diagnostics, [], undefined, c, undefined, [])
}

/** Builds the frozen, built error from a definition and what one occurrence gave it. */
export function assemble(
  definition: ErrorDefinition,
  shown: ShownValues,
  diagnostics: DiagnosticErrorData | undefined,
  causes: readonly NormalizedError[],
  aggregate: readonly NormalizedError[] | undefined,
  c: Collector,
  retry: RetryMetadata | undefined,
  extraGroups: readonly string[],
  context?: ErrorContext,
): NormalizedError {
  definition = ownView(definition)
  shown = ownView(shown)
  return Object.freeze(
    markBuilt({
      schemaVersion: SCHEMA_VERSION,
      identity: definition.identity,
      category: definition.category,
      level: definition.level,
      groups: Object.freeze(
        [...new Set([...definition.groups, ...extraGroups])].slice(0, MAX_GROUPS),
      ),
      public: definitionPublicData(definition, shown),
      ...(diagnostics !== undefined ? { diagnostics } : {}),
      retry: retryFields(retry ?? definition.retry),
      ...(definition.deprecated !== undefined ? { deprecated: definition.deprecated } : {}),
      ...(context !== undefined ? { context } : {}),
      causes: Object.freeze([...causes]),
      ...(aggregate !== undefined
        ? { aggregate: Object.freeze({ errors: Object.freeze([...aggregate]) }) }
        : {}),
      ...(c.records.length > 0 ? { truncated: Object.freeze([...c.records]) } : {}),
    }),
  )
}

function diagnosticsOf(
  definition: ErrorDefinition,
  init: ErrorInit,
  options: BuildOptions,
  parameters: Readonly<Record<string, JsonValue>> | undefined,
  metadata: Readonly<Record<string, JsonValue>> | undefined,
  pass: Pass,
  c: Collector,
): DiagnosticErrorData {
  const built: { -readonly [K in keyof DiagnosticErrorData]: DiagnosticErrorData[K] } = {}
  // Developer text, filled with values that are already redacted, is read as authored.
  const fill = (template: string, where: string): string =>
    cleanString(fillPlaceholders(template, metadata, parameters), pass, c, where, true)
  if (definition.developerMessage !== undefined)
    built.message = fill(definition.developerMessage, "diagnostics.message")
  const fix = typeof init.fix === "string" ? init.fix : definition.developerFix
  if (fix !== undefined) built.fix = fill(fix, "diagnostics.fix")
  if (definition.docs !== undefined)
    built.docs = cleanString(definition.docs, pass, c, "diagnostics.docs")
  if (Object.prototype.hasOwnProperty.call(options, "thrown")) {
    built.thrownType = thrownTypeOf(options.thrown, pass.policy)
    const code = thrownCodeOf(options.thrown)
    if (code !== undefined)
      built.originalCode = cleanString(code, pass, c, "diagnostics.originalCode")
  }
  const remote = ownView(options).originalCode
  if (
    ownRead(built, "originalCode") === undefined &&
    remote !== undefined &&
    ORIGINAL_CODE.test(remote)
  )
    built.originalCode = cleanString(remote, pass, c, "diagnostics.originalCode")
  if (metadata !== undefined) built.metadata = metadata
  return Object.freeze(built)
}

/** The context, parsed; throws when the groups or the context are unusable (the caller drops them and retries). */
function checkedContext(
  options: BuildOptions,
  groups: readonly string[],
  pass: Pass,
  c: Collector,
): ErrorContext | undefined {
  if (groups.length > MAX_GROUPS || groups.some((g) => !isGroup(g)))
    // Only `buildError` sees these throws, so they carry no text.
    throw new TypeError()
  if (options.context === undefined) return undefined
  const context = parseContext(options.context, pass, c)
  if (context === undefined) throw new TypeError()
  return context
}

/** Only the metadata keys the definition lists, when it lists any; undefined when none are left. */
function keepMetadataKeys(
  supplied: Readonly<Record<string, JsonValue>> | undefined,
  definition: ErrorDefinition,
): Readonly<Record<string, JsonValue>> | undefined {
  const kept: Record<string, JsonValue> = Object.create(null)
  for (const [key, value] of Object.entries(supplied ?? {}))
    if (definition.diagnosticMetadataKeys?.includes(key) !== false)
      define(kept, key, { value, enumerable: true })
  return Object.keys(kept).length > 0 ? Object.freeze(kept) : undefined
}

function buildOnce(
  definition: ErrorDefinition,
  init: ErrorInit,
  options: BuildOptions,
): NormalizedError {
  definition = ownView(definition)
  const pass = newPass(resolveLimits(options.limits), options.redaction ?? DEFAULT_REDACTION)
  const c = new Collector()
  const groups = options.groups ?? []
  const context = checkedContext(options, groups, pass, c)
  const off = options.diagnostics === "off"
  const maintainer = definition.audience === "maintainer"
  const parameters = pickParameters(init.parameters, definition, pass, c)
  const fields = maintainer ? undefined : pickFields(init.fields, pass, c)
  // A maintainer error publishes no values: what the caller gave is kept for the server.
  const rawMetadata = maintainer
    ? {
        ...init.metadata,
        ...init.details,
        ...init.parameters,
        ...(init.fields === undefined ? {} : { fields: init.fields }),
      }
    : init.details === undefined
      ? init.metadata
      : { ...init.details, ...init.metadata }
  const supplied = off
    ? undefined
    : toJsonRecord(rawMetadata, pass, c, "diagnostics.metadata", "diagnostics.metadata")
  // Developer templates read the values redacted: diagnostics is a log, not the client.
  const templated =
    definition.developerMessage !== undefined ||
    definition.developerFix !== undefined ||
    typeof init.fix === "string"
  const redacted =
    off || !templated
      ? undefined
      : toJsonRecord(init.parameters, pass, c, "diagnostics.parameters", "diagnostics.parameters")
  const metadata = keepMetadataKeys(supplied, definition)
  const diagnostics = off
    ? undefined
    : diagnosticsOf(definition, init, options, redacted, metadata, pass, c)
  const max = pass.limits.maxAggregateErrors
  const causes = init.cause === undefined ? [] : [unknownOf(init.cause, pass, c, off)]
  const listed = Array.isArray(init.aggregate) ? init.aggregate : undefined
  if (listed !== undefined && listed.length > max)
    c.add("aggregate-count", "aggregate", listed.length - max)
  const aggregate = listed?.slice(0, max).map((child) => unknownOf(child, pass, c, off))
  return assemble(
    definition,
    { parameters, fields },
    diagnostics,
    causes,
    aggregate,
    c,
    isValidRetry(init.retry) ? init.retry : undefined,
    groups,
    context,
  )
}

/**
 * Builds a built error from a definition and one occurrence, without a thrown value to inspect, no parser and no
 * normalizer. Bad options never lose the code: they are dropped and the error is built without them.
 */
export function buildError(
  definition: ErrorDefinition,
  init: ErrorInit = {},
  options: BuildOptions = {},
): NormalizedError {
  const occurred = ownView(init ?? {})
  try {
    return buildOnce(definition, occurred, ownView(options))
  } catch {
    try {
      return buildOnce(definition, occurred, ownView({}))
    } catch {
      return buildOnce(CORE_UNKNOWN, ownView({}), ownView({ diagnostics: "off" }))
    }
  }
}
