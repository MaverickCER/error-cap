import { isBuiltError, ownView } from "../built/index.js"
import { CORE_UNKNOWN } from "../definitions/index.js"
import { normalizeError } from "../normalize/index.js"
import { clientCorrelationId, clientRetry } from "../public-data/index.js"
import { fingerprintOf, renderSnippet } from "../origin/index.js"
import type { RedactionPolicy } from "../redaction/index.js"
import { serializeError } from "../serialization/index.js"
import type { FieldProblem, ResolvedMessage } from "../messages/index.js"
import { fieldProblems, type MessageResolver, type ResolveRequest } from "../messages/index.js"
import type {
  ErrorLevel,
  JsonValue,
  NormalizedError,
  ParameterValue,
  RetryMetadata,
  TroubleshootingAction,
} from "../types/index.js"

/** What a browser or mobile client receives. It never holds the real message, the stack or any diagnostic data. */
export interface ClientError {
  /** The error's identity code, for example `ORDERS.NOT_FOUND`. */
  readonly code: string
  /** The error's category, for example `not-found`. */
  readonly category: string
  /** Localized text when the server has a message map; otherwise the default-language text. */
  readonly message: string
  /** Present when the client should translate: no server map, or `keepMessageId`. */
  readonly messageId?: string
  /** The declared parameters, when the error has any. */
  readonly parameters?: Readonly<Record<string, ParameterValue>>
  /** What the reader can do. Present when the error has troubleshooting. */
  readonly troubleshooting?: {
    /** The next step, for example `fix-input`. */
    readonly action: TroubleshootingAction
    /** The troubleshooting message id. Sent under the same rule as `messageId`. */
    readonly id?: string
    /** Localized help text. Present only when the server resolved it. */
    readonly text?: string
  }
  /** Failing field paths, so the client can show a message by each field and a summary. */
  readonly fields?: readonly FieldProblem[] | undefined
  /** Whether and when to retry. The reason stays on the server. */
  readonly retry: RetryMetadata
  /**
   * The error's correlation id, at most 128 characters, so a user can quote it to support. Present when the error's
   * context has one.
   */
  readonly correlationId?: string
}

/** Options for {@link toClientError}. The locale and value fields come from {@link ResolveRequest}. */
export interface ClientErrorOptions extends ResolveRequest {
  /**
   * The server's message map. With it the text is localized here and the message id is left out (the text replaces
   * it); without it the client gets the id to translate itself.
   * @defaultValue undefined, so the client gets `messageId` and the default-language message.
   */
  readonly resolver?: MessageResolver
  /**
   * Send the id even when the server localized the text.
   * @defaultValue false
   */
  readonly keepMessageId?: boolean
}

let unknownError: NormalizedError | undefined

/**
 * What a client gets in place of a value this library did not build: `CORE.UNKNOWN`, with none of the value's text,
 * code, values, field problems, correlation id or retry advice.
 */
/** `error` and the blocks read from it, each through {@link ownView}. */
export const viewed = (error: NormalizedError): NormalizedError => {
  const { public: shown, context, diagnostics, retry } = ownView(error)
  const blocks = {
    public: ownView(shown),
    context: ownView(context),
    diagnostics: ownView(diagnostics),
    retry: ownView(retry),
  }
  return ownView({ ...error, ...blocks } as NormalizedError)
}

export function publishable(error: NormalizedError): NormalizedError {
  if (isBuiltError(error)) return error
  unknownError ??= normalizeError(CORE_UNKNOWN.create(), { diagnostics: "off" })
  return unknownError
}

function fieldsOf(
  error: NormalizedError,
  resolved: ResolvedMessage | undefined,
): readonly FieldProblem[] | undefined {
  const fields = ownView(resolved)?.fields ?? fieldProblems(error)
  return fields !== undefined && fields.length > 0 ? fields : undefined
}

/**
 * The one public shape for a client. Real messages and stacks stay on the server in `diagnostics`.
 * @param given - An error this library built, from {@link tryCatch}, {@link fail} or {@link createNormalizer}. Anything
 *   else, such as an error read back from JSON, is published as `CORE.UNKNOWN`. Rebuild it first with
 *   `normalizer.normalize(value)`.
 * @param options - A resolver and the reader's locales or Accept-Language header. Omit it to send the default text.
 * @returns A frozen {@link ClientError}. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { toClientError } from "@maverickcer/error-cap"
 *
 * const body = toClientError(error, { resolver, acceptLanguage: request.headers.get("accept-language") ?? "" })
 * ```
 */
export function toClientError(
  given: NormalizedError,
  options: ClientErrorOptions = {},
): ClientError {
  const error = viewed(publishable(given))
  const settings = options
  options = ownView(options)
  const resolver = options.resolver
  const resolved: ResolvedMessage | undefined = resolver?.resolve(publishable(given), settings)
  const send = resolver === undefined || options.keepMessageId === true
  const t = error.public.troubleshooting
  const help = ownView(ownView(resolved)?.troubleshooting)?.text
  const correlationId = clientCorrelationId(error.context?.correlationId)
  return Object.freeze({
    code: error.identity.code,
    category: error.category,
    message: ownView(resolved)?.message ?? error.public.message,
    ...(send ? { messageId: error.public.messageId } : {}),
    ...(error.public.parameters !== undefined ? { parameters: error.public.parameters } : {}),
    ...(t !== undefined
      ? {
          troubleshooting: Object.freeze({
            action: t.action,
            ...(send ? { id: t.id } : {}),
            ...(help !== undefined ? { text: help } : {}),
          }),
        }
      : {}),
    ...(fieldsOf(error, resolved) !== undefined ? { fields: fieldsOf(error, resolved) } : {}),
    retry: clientRetry(ownView(error.retry)),
    ...(correlationId !== undefined ? { correlationId } : {}),
  })
}

/**
 * The LogTape method to call: `logger[logLevelOf(error)](message, toLogProperties(error))`. A transport can filter on
 * it, for example to email on `fatal`.
 * @param error - A normalized error.
 * @returns The error's level, from `trace` to `fatal`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * logger[logLevelOf(error)]("Request failed", toLogProperties(error))
 * ```
 */
export function logLevelOf(error: NormalizedError): ErrorLevel {
  return error.level
}

/** The most causes or problems `toLogProperties` lists. `causeCount` and `aggregateCount` count what the error holds. */
const MAX_LOGGED_RELATIONS = 50

function pathText(value: JsonValue | undefined): string | undefined {
  if (typeof value === "string") return value
  if (Array.isArray(value))
    return value.every((part) => typeof part === "string" || typeof part === "number")
      ? value.join(".")
      : undefined
  return undefined
}

// Control characters, line separators and the invisible characters that reorder or hide text (bidirectional
// controls, zero-width characters, the byte order mark, tag characters).
const LOG_BREAKS =
  // eslint-disable-next-line no-control-regex -- control characters are what this pattern is for
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu
const SHORT_ESCAPES: Readonly<Record<string, string>> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" }

/** `text` with each character LOG_BREAKS matches written as an escape (`\n`, `\u001b`, `\u{e0041}`). */
function escapeText(text: string): string {
  return text.replace(LOG_BREAKS, (c) => {
    const short = SHORT_ESCAPES[c]
    if (short !== undefined) return short
    const code = c.codePointAt(0) as number
    // A character beyond the basic plane is two units long.
    return c.length > 1 ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`
  })
}

/**
 * Every string in a log value, keys included, with line breaks, control characters and invisible direction
 * controls written as escapes, so that text in an error cannot start a line of its own in a log file or reorder
 * what a reader sees. Other characters are not changed.
 */
function escapeForLog(value: JsonValue): JsonValue {
  if (typeof value === "string") return escapeText(value)
  if (Array.isArray(value)) return value.map(escapeForLog)
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [escapeText(k), escapeForLog(v)]),
    )
  return value
}

/** One child error as a flat log record. */
function relationRecord(child: NormalizedError): JsonValue {
  const d = ownView(ownView(child).diagnostics)
  const message = d?.message ?? child.public.message
  const path = pathText(d?.metadata?.["path"])
  return {
    code: child.identity.code,
    message,
    ...(path !== undefined ? { path } : {}),
    ...(d?.thrownType !== undefined ? { thrownType: d.thrownType } : {}),
    ...(d?.originalCode !== undefined ? { originalCode: d.originalCode } : {}),
  }
}

/** A copy of an error this library did not build, redacted and bounded again. It carries `CORE.UNKNOWN` when it cannot be read. */
function rereadForLog(
  error: NormalizedError,
  redaction: RedactionPolicy | undefined,
): NormalizedError {
  try {
    return serializeError(error, { diagnostics: true, ...(redaction ? { redaction } : {}) })
  } catch {
    return normalizeError(CORE_UNKNOWN.create(), { diagnostics: "off" })
  }
}

/** The log fields that come from an error's diagnostics block, each only when the block holds it. */
function addDiagnosticFields(
  out: Record<string, JsonValue>,
  d: NormalizedError["diagnostics"],
): void {
  if (d === undefined) return
  const plain = {
    errorMessage: d.message,
    stack: d.stack,
    thrownType: d.thrownType,
    fix: d.fix,
    docs: d.docs,
    provider: d.provider,
    originalCode: d.originalCode,
    metadata: d.metadata,
  } as const
  for (const [key, value] of Object.entries(plain)) if (value !== undefined) out[key] = value
  if (d.origin !== undefined) out["origin"] = `${d.origin.file}:${d.origin.line}:${d.origin.column}`
  if (d.snippet !== undefined) out["snippet"] = renderSnippet(d.snippet)
}

/**
 * Plain, flat properties describing an error for a structured logger such as LogTape. error-cap itself never logs.
 * Diagnostics such as the stack are included, so send the result only to your own log sink, never to a client.
 * @param given - A normalized error. One this library did not build is redacted and bounded again first.
 * @param options - `redaction` is the policy for that second pass.
 * @returns A frozen object of JSON values: code, level, fingerprint, retry flag, the diagnostics, the `metadata`, and
 *   `causes` and `problems` (the aggregate) as lists of `{ code, message, path?, thrownType?, originalCode? }`, at
 *   most 50 each. `causeCount` and `aggregateCount` count what the error holds, not what was cut at a size limit:
 *   `truncated` names each kind of cut, and `error.truncated` gives the number left out where it was counted.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * logger.error("Request failed", { ...toLogProperties(error) })
 * ```
 */
export function toLogProperties(
  given: NormalizedError,
  options: { readonly redaction?: RedactionPolicy } = {},
): Readonly<Record<string, JsonValue>> {
  const error = viewed(
    isBuiltError(given) ? given : rereadForLog(given, ownView(options).redaction),
  )
  const out: Record<string, JsonValue> = {
    errorCode: error.identity.code,
    errorVersion: error.identity.version,
    errorCategory: error.category,
    level: error.level,
    groups: [...error.groups],
    fingerprint: fingerprintOf(error),
    messageId: error.public.messageId,
    retryable: error.retry.retryable,
    causeCount: error.causes.length,
  }
  addDiagnosticFields(out, error.diagnostics)
  if (error.causes.length > 0)
    out["causes"] = error.causes.slice(0, MAX_LOGGED_RELATIONS).map(relationRecord)
  if (error.public.troubleshooting !== undefined)
    out["nextStep"] = error.public.troubleshooting.action
  if (error.aggregate !== undefined) {
    out["aggregateCount"] = error.aggregate.errors.length
    out["problems"] = error.aggregate.errors.slice(0, MAX_LOGGED_RELATIONS).map(relationRecord)
  }
  if (error.truncated !== undefined) out["truncated"] = error.truncated.map((t) => t.kind)
  for (const key of ["requestId", "correlationId", "traceId", "operation", "feature"] as const) {
    const v = error.context?.[key]
    if (v !== undefined) out[key] = v
  }
  return Object.freeze(escapeForLog(out) as Record<string, JsonValue>)
}
