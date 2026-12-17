import { markBuilt, ownView } from "../built/index.js"
import { parseContext } from "../context/index.js"
import {
  CORE_DESERIALIZATION_FAILED,
  CORE_UNKNOWN,
  CORE_UNSUPPORTED_SCHEMA,
  DefinitionRegistry,
  isCategory,
  isGroup,
  isLevel,
  isMessageId,
  MAX_GROUPS,
  isTroubleshootingAction,
  isValidIdentity,
  isValidRetry,
  type DefinitionSource,
  type ErrorDefinition,
} from "../definitions/index.js"
import { resolveLimits, TRUNCATION_KINDS } from "../limits/index.js"
import {
  definitionPublicData,
  isLibraryPublic,
  markPublic,
  pickFields,
  pickParameters,
} from "../public-data/index.js"
import { omit } from "../safe/index.js"
import { SCHEMA_VERSION } from "../normalize/index.js"
import { DEFAULT_REDACTION, type RedactionPolicy } from "../redaction/index.js"
import {
  cleanString,
  Collector,
  isObjectLike,
  newPass,
  readArray,
  readOwnData,
  toJsonRecord,
  type Pass,
} from "../safe/index.js"
import type {
  DeprecationInfo,
  DiagnosticErrorData,
  ErrorOrigin,
  SourceSnippet,
  JsonValue,
  NormalizedError,
  PublicErrorData,
  ResourceLimits,
  RetryMetadata,
  TruncationKind,
  TruncationRecord,
} from "../types/index.js"

/** The plain-JSON form of a normalized error. It has no prototypes and survives any JSON transport. */
export type SerializedError = NormalizedError

/** Schema versions this build can read. */
export const READABLE_SCHEMA_VERSIONS: readonly number[] = Object.freeze([1])
/** Schema version this build writes. */
export const WRITTEN_SCHEMA_VERSION = SCHEMA_VERSION

/** Options for `serializeError`, `stringifyError` and `deserializeError`. */
export interface SerializeOptions {
  /**
   * Include the diagnostics block. Diagnostics are still redacted.
   * @defaultValue false
   */
  readonly diagnostics?: boolean
  /**
   * Overrides for the work bounds. `maxSerializedBytes` caps the output size.
   * @defaultValue The default limits, where `maxSerializedBytes` is 65536.
   */
  readonly limits?: Partial<ResourceLimits>
  /**
   * The definitions that say what the public data of a payload may hold. A public block this library did not make is
   * rebuilt from the definition that matches its code and version; with no match it is `CORE.UNKNOWN`'s public text.
   * The core definitions are always known.
   * @defaultValue Only the core definitions.
   */
  readonly definitions?: readonly DefinitionSource[]
  /**
   * The policy applied while rebuilding the error.
   * @defaultValue The baseline policy, with no custom rules.
   */
  readonly redaction?: RedactionPolicy
}

/** Options for `deserializeError`. They are the same as the serialization options. */
export type DeserializeOptions = SerializeOptions

/** What `deserializeError` returns. Check `ok` first. A failure still carries a valid `error`. */
export type DeserializeResult =
  | {
      /** True when the payload was read. */
      readonly ok: true
      /** The rebuilt, redacted error. */
      readonly error: NormalizedError
    }
  | {
      /** False when the payload was rejected. */
      readonly ok: false
      /** Why it was rejected: a schema version this build cannot read, a malformed shape, a payload over `maxSerializedBytes`, or text that is not JSON. */
      readonly reason: "unsupported-version" | "invalid" | "too-large" | "invalid-json"
      /** A valid error describing the failure. The rejected payload is not included. */
      readonly error: NormalizedError
    }

/** A payload that is not a valid error. The message is fixed text naming the wrong part, never payload content. */
class Invalid extends Error {}

/** A payload written with a schema version this build cannot read. */
class Unsupported extends Invalid {}

const PROPERTIES_PER_ERROR = 100

interface Walk {
  readonly pass: Pass
  readonly diagnostics: boolean
  /** Cut relations that exceed the limits and record it, instead of rejecting the error. */
  readonly trim: boolean
  /** Where the public data of a foreign block comes from. */
  readonly registry: DefinitionRegistry
}

interface Core {
  readonly identity: NormalizedError["identity"]
  readonly category: NormalizedError["category"]
  readonly level: NormalizedError["level"]
  readonly groups: readonly string[]
  readonly retry: RetryMetadata
}

function str(
  props: ReadonlyMap<string, unknown>,
  key: string,
  pass: Pass,
  c: Collector,
  where: string,
): string | undefined {
  const value = props.get(key)
  if (value === undefined) return undefined
  if (typeof value !== "string") throw new Invalid(`${where}.${key} must be a string`)
  return cleanString(value, pass, c, `${where}.${key}`)
}

function requiredStr(
  props: ReadonlyMap<string, unknown>,
  key: string,
  pass: Pass,
  c: Collector,
  where: string,
): string {
  const text = str(props, key, pass, c, where)
  if (text === undefined) throw new Invalid(`${where}.${key} is required`)
  return text
}

/** A safe integer of at least `min`. Only a number passes `Number.isSafeInteger`. */
function isCount(value: unknown, min: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min
}

/** Reads a nested object field and fails with a message naming it. */
function readObject(
  value: unknown,
  pass: Pass,
  c: Collector,
  message: string,
): ReadonlyMap<string, unknown> {
  if (!isObjectLike(value)) throw new Invalid(message)
  return readOwnData(value, pass, c)
}

function readVersion(props: ReadonlyMap<string, unknown>): number {
  const version = props.get("schemaVersion")
  if (!Number.isSafeInteger(version)) throw new Invalid("schemaVersion must be an integer")
  if (!READABLE_SCHEMA_VERSIONS.includes(version as number))
    throw new Unsupported(`schemaVersion ${String(version)}`)
  return version as number
}

function readCore(props: ReadonlyMap<string, unknown>, pass: Pass, c: Collector): Core {
  // Read through descriptors first, so no getter on the input runs.
  const identity: unknown = Object.fromEntries(
    readObject(props.get("identity"), pass, c, "identity is malformed"),
  )
  if (!isValidIdentity(identity)) throw new Invalid("identity is malformed")
  const category = props.get("category")
  if (!isCategory(category)) throw new Invalid("category is malformed")
  const level = props.get("level")
  if (!isLevel(level)) throw new Invalid("level is malformed")
  const groups = readArray(props.get("groups"), MAX_GROUPS + 1, pass, c)
  if (groups === undefined || groups.length > MAX_GROUPS || !groups.every(isGroup))
    throw new Invalid("groups is malformed")
  // Read through descriptors, so no getter can pass the check and then give something else.
  const retry: unknown = Object.fromEntries(
    readObject(props.get("retry"), pass, c, "retry is malformed"),
  )
  if (!isValidRetry(retry)) throw new Invalid("retry is malformed")
  return { identity, category, level, groups, retry }
}

function checkTroubleshooting(pub: ReadonlyMap<string, unknown>, pass: Pass, c: Collector): void {
  if (!pub.has("troubleshooting")) return
  const t = readObject(
    pub.get("troubleshooting"),
    pass,
    c,
    "public.troubleshooting must be an object",
  )
  const id = t.get("id")
  const action = t.get("action")
  if (!isMessageId(id) || !isTroubleshootingAction(action))
    throw new Invalid("public.troubleshooting is malformed")
}

/**
 * The public data of one node. A block this library made already follows the publication rules and is copied. Any other
 * block is untrusted: its shape is checked, its text is dropped, and the block is rebuilt from the matching definition,
 * which keeps only the values it declares.
 */
function readPublic(
  props: ReadonlyMap<string, unknown>,
  identity: NormalizedError["identity"],
  walk: Walk,
  c: Collector,
): PublicErrorData {
  const given = props.get("public")
  if (isLibraryPublic(given)) return markPublic({ ...given })
  const { pass } = walk
  const pub = readObject(given, pass, c, "public is required")
  const message = pub.get("message")
  if (message !== undefined && typeof message !== "string")
    throw new Invalid("public.message must be a string")
  if (message === undefined || message === "") throw new Invalid("public.message is required")
  if (!isMessageId(pub.get("messageId"))) throw new Invalid("public.messageId is malformed")
  checkTroubleshooting(pub, pass, c)
  const parameters = pub.get("parameters")
  if (parameters !== undefined && (!isObjectLike(parameters) || Array.isArray(parameters)))
    throw new Invalid("public.parameters must be an object")
  const definition = walk.registry.find(identity.code, identity.version)
  if (definition === undefined) return definitionPublicData(CORE_UNKNOWN)
  return definitionPublicData(definition, {
    parameters: pickParameters(parameters, definition, pass, c, true),
    fields: pickFields(pub.get("fields"), pass, c),
  })
}

interface DiagnosticsDraft {
  message?: string
  stack?: string
  thrownType?: string
  source?: string
  provider?: string
  originalCode?: string
  fix?: string
  docs?: string
  origin?: ErrorOrigin
  snippet?: SourceSnippet
  metadata?: Readonly<Record<string, JsonValue>>
}

const DIAGNOSTIC_TEXT_KEYS = [
  "message",
  "stack",
  "thrownType",
  "source",
  "provider",
  "originalCode",
  "fix",
  "docs",
] as const

function readOrigin(raw: unknown, pass: Pass, c: Collector): ErrorOrigin {
  const op = readObject(raw, pass, c, "diagnostics.origin must be an object")
  const file = requiredStr(op, "file", pass, c, "diagnostics.origin")
  const fn = str(op, "function", pass, c, "diagnostics.origin")
  const line = op.get("line")
  const column = op.get("column")
  if (!isCount(line, 1) || !isCount(column, 1)) throw new Invalid("diagnostics.origin is malformed")
  return Object.freeze({ file, line, column, ...(fn !== undefined ? { function: fn } : {}) })
}

function readSnippet(raw: unknown, pass: Pass, c: Collector): SourceSnippet {
  const sp = readObject(raw, pass, c, "diagnostics.snippet must be an object")
  const before = requiredStr(sp, "before", pass, c, "diagnostics.snippet")
  const at = requiredStr(sp, "at", pass, c, "diagnostics.snippet")
  const after = requiredStr(sp, "after", pass, c, "diagnostics.snippet")
  return Object.freeze({ before, at, after })
}

function readDiagnostics(raw: unknown, pass: Pass, c: Collector): DiagnosticErrorData {
  const d = readObject(raw, pass, c, "diagnostics must be an object")
  const built: DiagnosticsDraft = {}
  if (d.has("origin")) built.origin = readOrigin(d.get("origin"), pass, c)
  if (d.has("snippet")) built.snippet = readSnippet(d.get("snippet"), pass, c)
  for (const key of DIAGNOSTIC_TEXT_KEYS) {
    const text = str(d, key, pass, c, "diagnostics")
    if (text !== undefined) built[key] = text
  }
  if (d.has("metadata")) {
    const metadata = toJsonRecord(
      d.get("metadata"),
      pass,
      c,
      "diagnostics.metadata",
      "diagnostics.metadata",
    )
    if (metadata === undefined) throw new Invalid("diagnostics.metadata must be an object")
    built.metadata = metadata
  }
  return Object.freeze(built)
}

function readDeprecated(raw: unknown, pass: Pass, c: Collector): DeprecationInfo {
  const d = readObject(raw, pass, c, "deprecated must be an object")
  const since = requiredStr(d, "since", pass, c, "deprecated")
  const replacedBy = str(d, "replacedBy", pass, c, "deprecated")
  const retired = d.get("retired")
  return Object.freeze({
    since,
    ...(replacedBy !== undefined ? { replacedBy } : {}),
    ...(retired === true ? { retired } : {}),
  })
}

function readChildren(
  key: "causes" | "errors",
  raw: unknown,
  walk: Walk,
  c: Collector,
  depth: number,
): NormalizedError[] {
  const { pass, trim } = walk
  const max = pass.limits.maxAggregateErrors
  const list = trim
    ? readArray(raw, max, pass, c, key, "aggregate-count")
    : readArray(raw, max + 1, pass, c, key)
  if (list === undefined) throw new Invalid(`${key} must be an array`)
  if (list.length > max) throw new Invalid(`${key} has too many entries`)
  if (list.length > 0 && depth >= pass.limits.maxCauseDepth) {
    if (!trim) throw new Invalid("nesting is too deep")
    c.add("cause-depth", key, list.length)
    return []
  }
  const kept: NormalizedError[] = []
  for (const item of list) {
    if (trim && pass.nodes <= 0) {
      c.add("error-count", key, list.length - kept.length)
      break
    }
    try {
      kept.push(rebuild(item, walk, depth + 1))
    } catch (error) {
      // The property budget ran out inside this child: keep what came before it.
      if (!(trim && pass.props <= 0)) throw error
      c.add("property-limit", key, list.length - kept.length)
      break
    }
  }
  return kept
}

function readAggregate(
  raw: unknown,
  walk: Walk,
  c: Collector,
  depth: number,
): NormalizedError["aggregate"] {
  const holder = readObject(raw, walk.pass, c, "aggregate must be an object")
  return Object.freeze({
    errors: Object.freeze(readChildren("errors", holder.get("errors"), walk, c, depth)),
  })
}

function readTruncationRecord(item: unknown, pass: Pass, c: Collector): TruncationRecord {
  const r = readObject(item, pass, c, "truncated entries must be objects")
  const kind = r.get("kind")
  // The set holds only strings, so this also refuses every other type.
  if (!TRUNCATION_KINDS.has(kind as string)) throw new Invalid("truncated kind is unknown")
  const where = str(r, "where", pass, c, "truncated")
  const omitted = r.get("omitted")
  if (omitted !== undefined && !isCount(omitted, 0))
    throw new Invalid("truncated.omitted is malformed")
  return Object.freeze({
    kind: kind as TruncationKind,
    ...(where !== undefined ? { where } : {}),
    ...(omitted !== undefined ? { omitted } : {}),
  })
}

/** Merges the records the collector made along the way with those the payload carried. */
function readTruncated(
  props: ReadonlyMap<string, unknown>,
  pass: Pass,
  c: Collector,
): TruncationRecord[] {
  const truncated: TruncationRecord[] = []
  if (props.has("truncated")) {
    const list = readArray(props.get("truncated"), 20, pass, c, "truncated")
    if (list === undefined) throw new Invalid("truncated must be an array")
    for (const item of list) truncated.push(readTruncationRecord(item, pass, c))
  }
  for (const record of c.records)
    if (!truncated.some((t) => t.kind === record.kind && t.where === record.where))
      truncated.push(record)
  return truncated
}

function freezeRetry(retry: RetryMetadata): RetryMetadata {
  retry = ownView(retry)
  return Object.freeze({
    retryable: retry.retryable,
    ...(retry.retryAfterMs !== undefined ? { retryAfterMs: retry.retryAfterMs } : {}),
    ...(retry.reason !== undefined ? { reason: retry.reason } : {}),
  })
}

function rebuild(value: unknown, walk: Walk, depth: number): NormalizedError {
  const { pass } = walk
  if (!isObjectLike(value) || typeof value === "function")
    throw new Invalid("error must be an object")
  if (pass.nodes <= 0) throw new Invalid("too many errors")
  pass.nodes--
  const c = new Collector()
  const props = readOwnData(value, pass, c)

  const schemaVersion = readVersion(props)
  const core = readCore(props, pass, c)
  const publicData = readPublic(props, core.identity, walk, c)
  const diagnostics =
    walk.diagnostics && props.has("diagnostics")
      ? readDiagnostics(props.get("diagnostics"), pass, c)
      : undefined
  const deprecated = props.has("deprecated")
    ? readDeprecated(props.get("deprecated"), pass, c)
    : undefined
  let context
  if (props.has("context")) {
    context = parseContext(props.get("context"), pass, c)
    if (context === undefined) throw new Invalid("context is malformed")
  }
  const causes = props.has("causes")
    ? readChildren("causes", props.get("causes"), walk, c, depth)
    : []
  const aggregate = props.has("aggregate")
    ? readAggregate(props.get("aggregate"), walk, c, depth)
    : undefined
  const truncated = readTruncated(props, pass, c)

  return Object.freeze({
    schemaVersion,
    identity: Object.freeze({
      namespace: core.identity.namespace,
      code: core.identity.code,
      version: core.identity.version,
    }),
    category: core.category,
    level: core.level,
    groups: Object.freeze([...core.groups]),
    public: publicData,
    ...(diagnostics !== undefined ? { diagnostics } : {}),
    retry: freezeRetry(core.retry),
    ...(deprecated !== undefined ? { deprecated } : {}),
    ...(context !== undefined ? { context } : {}),
    causes: Object.freeze(causes),
    ...(aggregate !== undefined ? { aggregate } : {}),
    ...(truncated.length > 0 ? { truncated: Object.freeze(truncated.slice(0, 20)) } : {}),
  })
}

/** UTF-8 byte length without relying on TextEncoder, which is not guaranteed on every runtime. */
function byteLength(text: string): number {
  let bytes = 0
  // Iterates by code point: a surrogate pair is one step of 4 bytes, and a lone surrogate takes 3.
  for (const char of text) {
    const point = char.codePointAt(0) as number
    if (point < 0x80) bytes += 1
    else if (point < 0x800) bytes += 2
    else if (point < 0x10000) bytes += 3
    else bytes += 4
  }
  return bytes
}

function failure(definition: ErrorDefinition, detail: string): NormalizedError {
  return Object.freeze(
    markBuilt({
      schemaVersion: SCHEMA_VERSION,
      identity: definition.identity,
      category: definition.category,
      level: definition.level,
      groups: definition.groups,
      public: definitionPublicData(definition),
      diagnostics: Object.freeze({ message: detail }),
      retry: Object.freeze({ ...definition.retry }),
      causes: Object.freeze([]),
    }),
  )
}

/** Rebuilds a normalized error from any value, allowing only known fields. Throws Invalid when the value is not a valid error. */
function sanitize(value: unknown, options: SerializeOptions, trim: boolean): NormalizedError {
  const limits = resolveLimits(options.limits)
  const pass = newPass(limits, options.redaction ?? DEFAULT_REDACTION)
  // One budget covers the whole tree, so by default it grows with the number of errors allowed in it.
  if (ownView(options.limits)?.maxInspectedProperties === undefined)
    pass.props = Math.max(pass.props, limits.maxErrorNodes * PROPERTIES_PER_ERROR)
  const walk: Walk = {
    pass,
    diagnostics: options.diagnostics === true,
    trim,
    registry: new DefinitionRegistry(options.definitions ?? []),
  }
  return rebuild(value, walk, 0)
}

/** Makes sure the output fits the byte limit by dropping diagnostics, then relations, recording what was dropped. */
function fit(error: NormalizedError, maxBytes: number): NormalizedError {
  const size = (e: NormalizedError): number => byteLength(JSON.stringify(e))
  if (size(error) <= maxBytes) return error
  const mark = (e: NormalizedError): TruncationRecord[] => [
    ...(ownView(e).truncated ?? []).slice(0, 19),
    { kind: "output-size" as const },
  ]
  const noDiagnostics: NormalizedError = Object.freeze({
    ...withoutDiagnostics(error),
    truncated: Object.freeze(mark(error)),
  })
  if (size(noDiagnostics) <= maxBytes) return noDiagnostics
  const rest = omit(noDiagnostics, "aggregate")
  const flat: NormalizedError = Object.freeze({ ...rest, causes: Object.freeze([]) })
  if (size(flat) <= maxBytes) return flat
  const { public: pub, ...minimal } = omit(flat, "context")
  const small: NormalizedError = Object.freeze({
    ...minimal,
    public: markPublic({
      message: pub.message.slice(0, 200),
      messageId: pub.messageId,
      ...(ownView(pub).troubleshooting !== undefined
        ? { troubleshooting: pub.troubleshooting }
        : {}),
    }),
  })
  if (size(small) <= maxBytes) return small
  // The records themselves may be what is too large, so only the reason for this cut is kept.
  return Object.freeze({
    ...small,
    truncated: Object.freeze([Object.freeze({ kind: "output-size" as const })]),
  })
}

function withoutDiagnostics(error: NormalizedError): NormalizedError {
  return omit(error, "diagnostics")
}

/**
 * Produces the plain JSON form of an error, ready to send between processes. The error is rebuilt field by field,
 * so nothing outside the contract is serialized. Diagnostics and context pass redaction again. A public block this
 * library did not make is rebuilt from `definitions`.
 *
 * @param error - The normalized error.
 * @param options - Whether to include diagnostics, the limits and the redaction policy.
 * @returns A plain object with no prototypes. It has the public block, and diagnostics only with `diagnostics: true`.
 * @throws TypeError when `error` is not a valid normalized error.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, serializeError } from "@maverickcer/error-cap"
 *
 * const plain = serializeError(normalizeError(new Error("boom")))
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export function serializeError(
  error: NormalizedError,
  options: SerializeOptions = {},
): SerializedError {
  options = ownView(options)
  const limits = resolveLimits(options.limits)
  try {
    return fit(sanitize(error, options, true), limits.maxSerializedBytes)
  } catch (failed) {
    if (failed instanceof Invalid)
      throw new TypeError(`Cannot serialize: ${failed.message}.`, { cause: failed })
    throw failed
  }
}

/**
 * Serializes an error to a JSON string. It is `serializeError` followed by `JSON.stringify`.
 *
 * @param error - The normalized error.
 * @param options - Whether to include diagnostics, the limits and the redaction policy.
 * @returns The JSON text.
 * @throws TypeError when `error` is not a valid normalized error.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, stringifyError } from "@maverickcer/error-cap"
 *
 * const text = stringifyError(normalizeError(new Error("boom")))
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export function stringifyError(error: NormalizedError, options: SerializeOptions = {}): string {
  return escapeInvisible(JSON.stringify(serializeError(error, options)))
}

// Characters JSON leaves raw that a log line or a terminal can act on: DEL and the C1 controls, line separators,
// bidirectional controls, zero-width characters, the byte order mark and tag characters (as surrogate pairs).
const RAW_IN_JSON =
  /[\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|\udb40[\udc00-\udc7f]/g

/** JSON text with those characters written as `\uXXXX`, which parses back to the same value. */
function escapeInvisible(json: string): string {
  return json.replace(RAW_IN_JSON, (c) =>
    Array.from(
      { length: c.length },
      (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`,
    ).join(""),
  )
}

/**
 * Reads an untrusted payload, from an object or a JSON string. It never throws. A failure comes back as `ok: false`
 * with a valid error that describes it and does not include the rejected payload.
 *
 * @param input - The parsed object or the JSON text.
 * @param options - Whether to keep diagnostics, the limits and the redaction policy.
 * @returns `{ ok: true, error }` with the rebuilt error, or `{ ok: false, reason, error }`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { deserializeError, normalizeError, stringifyError } from "@maverickcer/error-cap"
 *
 * const result = deserializeError(stringifyError(normalizeError(new Error("boom"))))
 * if (result.ok) console.log(result.error.identity.code)
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export function deserializeError(
  input: unknown,
  options: DeserializeOptions = {},
): DeserializeResult {
  options = ownView(options)
  const limits = resolveLimits(options.limits)
  let value = input
  if (typeof input === "string") {
    if (byteLength(input) > limits.maxSerializedBytes)
      return {
        ok: false,
        reason: "too-large",
        error: failure(CORE_DESERIALIZATION_FAILED, "payload exceeds maxSerializedBytes"),
      }
    try {
      value = JSON.parse(input)
    } catch {
      return {
        ok: false,
        reason: "invalid-json",
        error: failure(CORE_DESERIALIZATION_FAILED, "payload is not valid JSON"),
      }
    }
  }
  try {
    const rebuilt = sanitize(value, options, false)
    if (byteLength(JSON.stringify(rebuilt)) > limits.maxSerializedBytes) {
      return {
        ok: false,
        reason: "too-large",
        error: failure(CORE_DESERIALIZATION_FAILED, "payload exceeds maxSerializedBytes"),
      }
    }
    return { ok: true, error: rebuilt }
  } catch (error) {
    if (error instanceof Unsupported) {
      return {
        ok: false,
        reason: "unsupported-version",
        error: failure(CORE_UNSUPPORTED_SCHEMA, "unsupported schema version"),
      }
    }
    return {
      ok: false,
      reason: "invalid",
      error: failure(
        CORE_DESERIALIZATION_FAILED,
        error instanceof Invalid ? error.message : "malformed payload",
      ),
    }
  }
}
