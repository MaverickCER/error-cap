import { isBuiltError, ownView } from "../built/index.js"
import { publishable, toClientError, viewed, type ClientErrorOptions } from "../client/index.js"
import { DefinitionRegistry, type DefinitionSource } from "../definitions/index.js"
import { clientCorrelationId, clientRetry } from "../public-data/index.js"
import { fromProblemDetails } from "../problem-details/index.js"
import { serializeError, type SerializeOptions } from "../serialization/index.js"
import type {
  JsonValue,
  NormalizedError,
  ParameterValue,
  ProblemCode,
  RetryMetadata,
  TroubleshootingAction,
} from "../types/index.js"
import type { SerializedError } from "../serialization/index.js"

/** An HTTP token: the only characters a header name may hold. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
// eslint-disable-next-line no-control-regex -- control characters are the point of this pattern
const HEADER_CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g
/** Names that change how a response is framed, cached, secured or who may read it. */
const RESERVED_HEADER =
  /^(?:set-cookie|connection|keep-alive|transfer-encoding|upgrade|proxy-connection|te|trailer|location|cache-control|strict-transport-security|referrer-policy|x-content-type-options|content-.*|access-control-.*)$/
/** Replaces control characters and Unicode line breaks, which no header value may hold, with a space. */
const headerText = (value: string): string => value.replace(HEADER_CONTROLS, " ").trim()

// A year. A longer delay is not worth telling a client, and very large numbers print in exponent form.
const MAX_RETRY_SECONDS = 31_536_000
const retrySeconds = (ms: number): number => Math.min(Math.ceil(ms / 1000), MAX_RETRY_SECONDS)

/** The statuses that carry no body: every 1xx, 204, 205 and 304. */
const bodyless = (status: number): boolean =>
  status < 200 || status === 204 || status === 205 || status === 304

/** A status the caller chose: an integer from 100 to 599 that can carry a body, else a named RangeError. */
function checkedStatus(status: unknown): number {
  // Only a number is an integer.
  if (!Number.isInteger(status) || (status as number) < 100 || (status as number) > 599)
    throw new RangeError("status must be an integer from 100 to 599.")
  if (bodyless(status as number))
    throw new RangeError(
      `status ${status} carries no body: 1xx, 204, 205 and 304 are refused, so the error body is never dropped.`,
    )
  return status as number
}

/**
 * The status when the options give none: the definition's `httpStatus` (error-cap's own definitions and any in
 * `definitions`), and 500 for an unknown code, an unbuilt value or a status that carries no body.
 */
function derivedStatus(
  error: NormalizedError,
  definitions: readonly DefinitionSource[] | undefined,
): number {
  const status = httpStatusFrom(Array.isArray(definitions) ? definitions : [], 500)(error)
  return bodyless(status) ? 500 : status
}

/** The status of a response: the options' number or function, else the definition's. */
function responseStatus(
  error: NormalizedError,
  options: { readonly status?: unknown; readonly definitions?: readonly DefinitionSource[] },
): number {
  const given = options.status
  if (given === undefined) return derivedStatus(error, options.definitions)
  return checkedStatus(
    typeof given === "function" ? (given as (e: NormalizedError) => unknown)(error) : given,
  )
}

/** The options as an object: a value that is not one counts as no options. */
const objectOf = <T extends object>(value: T): T =>
  ownView(typeof value === "object" && value !== null ? value : ({} as T))

const MAX_INSTANCE = 2048
/** Schemes that run or embed content when a reader follows the link. */
const ACTIVE_SCHEME = /^\s*(?:javascript|data|vbscript|file):/i
/** A sandbox for the body, so a browser that opens the response directly runs and frames nothing. */
const CONTENT_POLICY = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox"
const cleanUri = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  const text = value.replace(HEADER_CONTROLS, "").slice(0, MAX_INSTANCE)
  return text === "" || ACTIVE_SCHEME.test(text) ? undefined : text
}

/** The `cache-control` header of an error response: `no-store`, the caller's text, or none with `false`. */
function cacheHeader(setting: unknown): string | undefined {
  if (setting === false) return undefined
  if (typeof setting === "string") return headerText(setting) || undefined
  return "no-store"
}

function addTransportSecurity(headers: Record<string, string>, value: unknown): void {
  const text = typeof value === "string" ? headerText(value) : ""
  if (text !== "") headers["strict-transport-security"] = text
}

/** A framework-neutral HTTP response: a status, headers and a public-only body. Pass the parts to your framework's response. */
export interface HttpResponseDescriptor {
  /** The HTTP status code, an integer from 100 to 599. */
  readonly status: number
  /** Header names in lower case. Always holds `content-type`, `x-content-type-options: nosniff` and a sandboxing `content-security-policy`; may hold the correlation id and `retry-after`. */
  readonly headers: Readonly<Record<string, string>>
  /** The public block, the retry advice and the correlation id. Send it as JSON. */
  readonly body: SerializedError
}

/** Options for {@link toHttpResponse}. The `limits` and `redaction` options are the serializer's. */
export interface HttpResponseOptions extends Pick<SerializeOptions, "limits" | "redaction"> {
  /**
   * The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
   * 304) or is outside 100 to 599 throws `RangeError`.
   * @defaultValue undefined, so the status is the `httpStatus` of the error's definition, or 500.
   */
  readonly status?: number | ((error: NormalizedError) => number)
  /**
   * The definitions whose `httpStatus` gives the status when `status` is left out. The core definitions are always known.
   * @defaultValue undefined, so only the core definitions are known.
   */
  readonly definitions?: readonly DefinitionSource[]
  /**
   * The `cache-control` header. A string replaces the default and `false` leaves the header out.
   * @defaultValue "no-store"
   */
  readonly cacheControl?: string | false
  /**
   * The `strict-transport-security` header, for an app that sets it on every response.
   * @defaultValue undefined, so the header is left to the server or edge.
   */
  readonly strictTransportSecurity?: string
  /**
   * Header that carries the correlation id when the error has one. The name is lower-cased.
   * @defaultValue undefined, so no correlation header is sent.
   */
  readonly correlationHeader?: string
  /**
   * Send `Retry-After` (whole seconds, rounded up) when the error carries `retryAfterMs`.
   * @defaultValue true
   */
  readonly retryAfter?: boolean
}

/**
 * Builds a framework-neutral response description. The body holds only `schemaVersion`, `identity`, `category`,
 * `level`, `public`, `retry` and `context.correlationId`, with `groups` and `causes` empty: no other context member,
 * group, cause, aggregate child, truncation record or diagnostic. A value that is not a built error is sent as
 * `CORE.UNKNOWN`.
 *
 * @param given - The built error to send.
 * @param settings - The status policy, an optional correlation header and the serializer's limits and redaction.
 * @returns A frozen descriptor with `status`, `headers` and `body`.
 * @throws RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304).
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toHttpResponse } from "@maverickcer/error-cap/http"
 *
 * const error = normalizeError(new Error("boom"))
 * const response = toHttpResponse(error)
 * console.log(response.status, response.headers["content-type"])
 * ```
 */
export function toHttpResponse(
  given: NormalizedError,
  settings: HttpResponseOptions = {},
): HttpResponseDescriptor {
  const options = objectOf(settings)
  const status = responseStatus(given, options)
  const error = viewed(publishable(given))
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "content-security-policy": CONTENT_POLICY,
    "referrer-policy": "no-referrer",
  }
  const cache = cacheHeader(options.cacheControl)
  if (cache !== undefined) headers["cache-control"] = cache
  addTransportSecurity(headers, options.strictTransportSecurity)
  const header = options.correlationHeader
  const correlationId = clientCorrelationId(error.context?.correlationId)
  if (
    typeof header === "string" &&
    correlationId !== undefined &&
    HEADER_NAME.test(header) &&
    !RESERVED_HEADER.test(header.toLowerCase())
  )
    headers[header.toLowerCase()] = headerText(correlationId)
  if (options.retryAfter !== false && error.retry.retryAfterMs !== undefined)
    headers["retry-after"] = String(retrySeconds(error.retry.retryAfterMs))
  const serializeOptions: SerializeOptions = {
    ...(options.limits ? { limits: options.limits } : {}),
    ...(options.redaction ? { redaction: options.redaction } : {}),
  }
  const shown: NormalizedError = {
    schemaVersion: error.schemaVersion,
    identity: error.identity,
    category: error.category,
    level: error.level,
    groups: [],
    public: error.public,
    retry: clientRetry(error.retry),
    causes: [],
    ...(correlationId !== undefined ? { context: { correlationId } } : {}),
  }
  return Object.freeze({
    status,
    headers: Object.freeze(headers),
    body: serializeError(shown, serializeOptions),
  })
}

/** Options for {@link toProblemDetails}. The inherited options control message localization. */
export interface ProblemDetailsOptions extends ClientErrorOptions {
  /**
   * The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
   * 304) or is outside 100 to 599 throws `RangeError`.
   * @defaultValue undefined, so the status is the `httpStatus` of the error's definition (from `definitions`), or 500.
   */
  readonly status?: number | ((error: NormalizedError) => number)
  /**
   * Prefix for the `type` URI, such as your errors page address ending in a slash. The error code is appended. Without it `type` is `about:blank`.
   * @defaultValue undefined, so `type` is "about:blank".
   */
  readonly typeBase?: string
  /**
   * The `instance` URI of this occurrence, such as a request path or id. Control characters and line breaks are
   * removed and the text is cut at 2048 characters; an empty result leaves `instance` out.
   * @defaultValue undefined, so `instance` is left out.
   */
  readonly instance?: string
  /**
   * Extra members of the problem body. A name the body already declares, or one that is unsafe (`__proto__`,
   * `constructor`, `prototype`), throws `TypeError`.
   * @defaultValue No extensions.
   */
  readonly extensions?: Readonly<Record<string, JsonValue>>
  /**
   * Replaces the `title`. Return undefined to keep the default.
   * @defaultValue undefined, so the default title applies.
   */
  readonly titles?: (status: number, error: NormalizedError) => string | undefined
  /**
   * The definitions that hold per-type titles (used only with a `typeBase`, so the title is stable for a type) and the
   * `httpStatus` that gives the status when `status` is left out.
   * @defaultValue undefined, so the title is the status phrase and only the core definitions give a status.
   */
  readonly definitions?: readonly DefinitionSource[]
}

/** An RFC 9457 problem details object (`application/problem+json`). Built from the client shape, so it never holds diagnostics. */
export interface ProblemDetails {
  /** The problem type URI: the `typeBase` followed by the error code, or "about:blank" without a base. */
  readonly type: string
  /**
   * Always present. With "about:blank", the HTTP status phrase (RFC 9457 4.2.1). With a `typeBase`, the definition's
   * `title` when `definitions` holds one, else the status phrase (RFC 9457 3.1.3: stable per type).
   */
  readonly title: string
  /** The HTTP status code. */
  readonly status: number
  /** The public message, localized when the options carry a resolver. */
  readonly detail: string
  /** The URI of this occurrence. Absent unless the options set `instance`. */
  readonly instance?: string
  /** The stable error code, for example "STRIPE.RATE_LIMITED". */
  readonly code: string
  /** The error category, for example "validation". */
  readonly category: string
  /** The message id for the client to translate. Absent when the server localized the text. */
  readonly messageId?: string
  /** The next step for the reader. Absent when the error has none. */
  readonly nextStep?: {
    /** What the reader can do. */
    readonly action: TroubleshootingAction
    /** The help text, when the error has one. */
    readonly text?: string
  }
  /** The declared parameters. Absent when the error has none. */
  readonly parameters?: Readonly<Record<string, ParameterValue>>
  /** Per-field problems, such as validation issues. Absent when the error has none. */
  readonly errors?: readonly {
    /** Where the problem is: identifiers and array indexes, outermost first; any other segment is `"?"`. */
    readonly path: readonly (string | number)[]
    /** What is wrong, one of `PROBLEM_CODES`. */
    readonly code: ProblemCode
    /** The message id of the problem. */
    readonly messageId?: string
    /** The readable message of the problem. */
    readonly message?: string
  }[]
  /** Seconds to wait before trying again. Absent when the error gives no delay. */
  readonly retryAfterSeconds?: number
  /** Whether trying again can help: true, false or "unknown". */
  readonly retryable: RetryMetadata["retryable"]
  /** Members the options added. */
  readonly [extension: string]: unknown
}

/** The members `ProblemDetails` declares. An extension may not use them. */
const RESERVED = new Set([
  "type",
  "title",
  "status",
  "detail",
  "instance",
  "code",
  "category",
  "messageId",
  "nextStep",
  "parameters",
  "errors",
  "retryAfterSeconds",
  "retryable",
  "__proto__",
  "constructor",
  "prototype",
])

const PHRASES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  412: "Precondition Failed",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  423: "Locked",
  428: "Precondition Required",
  429: "Too Many Requests",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
}

/** The HTTP status phrase, or the phrase of the status class when the status has none here. */
function statusPhrase(status: number): string {
  return (
    PHRASES[status] ?? (status > 499 ? "Server Error" : status > 399 ? "Client Error" : "Error")
  )
}

function assertExtensions(extensions: ProblemDetailsOptions["extensions"]): void {
  for (const name of Object.keys(extensions ?? {}))
    if (RESERVED.has(name))
      throw new TypeError(`The extension name "${name}" is reserved or unsafe.`)
}

/** The title of a type: the owner's, when the options carry the definitions. */
function typeTitle(code: string, options: ProblemDetailsOptions): string | undefined {
  if (options.typeBase === undefined) return undefined
  const found = new DefinitionRegistry(options.definitions).find(code)
  return ownView(found)?.title
}

/**
 * Builds RFC 9457 problem details for any HTTP framework. `title` is a stable phrase, `detail` is the public message
 * (localized when the options carry a resolver) and `nextStep` is what the reader can do. The object is built from the
 * client shape, so it never holds diagnostics. A value that is not a built error is published as `CORE.UNKNOWN`.
 *
 * @param error - The built error to describe.
 * @param settings - The status policy, the `typeBase` and `instance` URIs, extensions, titles and the message localization options.
 * @returns A frozen problem details object. Send it with the content type `application/problem+json`.
 * @throws RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304). TypeError for a reserved extension name.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toProblemDetails } from "@maverickcer/error-cap/http"
 *
 * const error = normalizeError(new Error("boom"))
 * const problem = toProblemDetails(error, { instance: "/orders/42" })
 * console.log(problem.type, problem.status) // "about:blank" 500
 * ```
 */
export function toProblemDetails(
  error: NormalizedError,
  settings: ProblemDetailsOptions = {},
): ProblemDetails {
  const options = objectOf(settings)
  const status = responseStatus(error, options)
  assertExtensions(options.extensions)
  const client = ownView(toClientError(error, settings ?? {}))
  const { retryAfterMs, retryable } = ownView(client.retry)
  const typeBase = cleanUri(options.typeBase)
  const instance = cleanUri(options.instance)
  const title =
    (options.titles === undefined
      ? undefined
      : Reflect.apply(options.titles, settings, [status, error])) ??
    typeTitle(client.code, options) ??
    statusPhrase(status)
  return Object.freeze({
    ...options.extensions,
    type: typeBase !== undefined ? `${typeBase}${client.code}` : "about:blank",
    title,
    status,
    detail: client.message,
    ...(instance !== undefined ? { instance } : {}),
    code: client.code,
    category: client.category,
    ...(client.messageId !== undefined ? { messageId: client.messageId } : {}),
    ...(client.troubleshooting !== undefined
      ? {
          nextStep: Object.freeze({
            action: client.troubleshooting.action,
            ...(ownView(client.troubleshooting).text !== undefined
              ? { text: client.troubleshooting.text }
              : {}),
          }),
        }
      : {}),
    ...(client.parameters !== undefined ? { parameters: client.parameters } : {}),
    ...(client.fields !== undefined ? { errors: client.fields } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterSeconds: retrySeconds(retryAfterMs) } : {}),
    retryable,
  })
}

/**
 * The status function for `toHttpResponse` and `toProblemDetails`: each definition's `httpStatus`, with error-cap's own
 * definitions always included. A code with no status, and a value that is not a built error, gives `fallback`.
 *
 * @param sources - Definitions or catalogs that carry `httpStatus`.
 * @param fallback - The status for any other code, an integer from 100 to 599.
 * @returns A function from an error to a status.
 * @throws RangeError when `fallback` is not an integer from 100 to 599.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { httpStatusFrom } from "@maverickcer/error-cap/http"
 *
 * const status = httpStatusFrom([], 500)
 * ```
 */
export function httpStatusFrom(
  sources: readonly DefinitionSource[],
  fallback: number,
): (error: NormalizedError) => number {
  if (!Number.isInteger(fallback) || fallback < 100 || fallback > 599)
    throw new RangeError("fallback must be an integer from 100 to 599.")
  const registry = new DefinitionRegistry(sources)
  return (error) => {
    if (!isBuiltError(error)) return fallback
    const found = ownView(registry.find(error.identity.code, error.identity.version))
    return found?.httpStatus ?? fallback
  }
}

/** The OpenAPI 3.1 schema object of the problem body {@link toProblemDetails} builds. */
export const problemDetailsSchema: Readonly<Record<string, JsonValue>> = Object.freeze({
  type: "object",
  required: ["type", "title", "status", "detail", "code", "category", "retryable"],
  properties: {
    type: { type: "string" },
    title: { type: "string" },
    status: { type: "integer", minimum: 100, maximum: 599 },
    detail: { type: "string" },
    instance: { type: "string" },
    code: {
      type: "string",
      pattern: "^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*\\.[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$",
    },
    category: { type: "string" },
    messageId: { type: "string" },
    nextStep: {
      type: "object",
      required: ["action"],
      properties: { action: { type: "string" }, text: { type: "string" } },
    },
    parameters: {
      type: "object",
      additionalProperties: { type: ["string", "number", "boolean"] },
    },
    errors: {
      type: "array",
      items: {
        type: "object",
        required: ["path", "code"],
        properties: {
          path: { type: "array", items: { type: ["string", "integer"] } },
          code: { type: "string" },
          messageId: { type: "string" },
          message: { type: "string" },
        },
      },
    },
    retryAfterSeconds: { type: "integer", minimum: 0 },
    retryable: { oneOf: [{ type: "boolean" }, { const: "unknown" }] },
  },
  additionalProperties: true,
})

export { fromProblemDetails }

const LANGUAGE_TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,7}$/

const isRecord = (value: unknown): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string"

/**
 * Tells whether a value, such as a parsed response body, has the shape `toProblemDetails` builds.
 *
 * @param value - Anything.
 * @returns True when the required members are present with the right types. Extra members are allowed.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. It never throws.
 * @example
 * ```ts
 * import { isProblemDetails } from "@maverickcer/error-cap/http"
 *
 * isProblemDetails({ status: 404 }) // false
 * ```
 */
export function isProblemDetails(value: unknown): value is ProblemDetails {
  try {
    if (typeof value !== "object" || !value || Array.isArray(value)) return false
    const body = value as Partial<ProblemDetails>
    return hasRequiredMembers(body) && hasValidOptionalMembers(body)
  } catch {
    return false
  }
}

/** The members `ProblemDetails` declares as required, with the right types. */
function hasRequiredMembers(body: Partial<ProblemDetails>): boolean {
  const { type, title, status, detail, code, category, retryable } = ownView(body)
  return (
    [type, title, detail, code, category].every((member) => typeof member === "string") &&
    Number.isInteger(status) &&
    (status ?? 0) >= 100 &&
    (status ?? 0) <= 599 &&
    (retryable === true || retryable === false || retryable === "unknown")
  )
}

/** The members that may be absent, with the right types when they are there. */
function hasValidOptionalMembers(given: Partial<ProblemDetails>): boolean {
  const body = ownView(given)
  return (
    optionalString(body.instance) &&
    optionalString(body.messageId) &&
    (body.parameters === undefined || isRecord(body.parameters)) &&
    (body.errors === undefined || Array.isArray(body.errors)) &&
    (body.nextStep === undefined || isRecord(body.nextStep)) &&
    (body.retryAfterSeconds === undefined ||
      (Number.isSafeInteger(body.retryAfterSeconds) && body.retryAfterSeconds >= 0))
  )
}

/** Options for {@link toProblemResponse}. */
export interface ProblemResponseOptions {
  /**
   * The language of the text, sent as `content-language`.
   * @defaultValue undefined, so there is no `content-language` header.
   */
  readonly locale?: string
  /**
   * The `cache-control` header. A string replaces the default and `false` leaves the header out.
   * @defaultValue "no-store"
   */
  readonly cacheControl?: string | false
  /**
   * The `strict-transport-security` header, for an app that sets it on every response.
   * @defaultValue undefined, so the header is left to the server or edge.
   */
  readonly strictTransportSecurity?: string
}

/** An HTTP response carrying a problem, for any framework. */
export interface ProblemResponseDescriptor {
  /** The status of the problem. */
  readonly status: number
  /** `content-type`, and `content-language` and `retry-after` when known. */
  readonly headers: Readonly<Record<string, string>>
  /** The problem itself. Send it as JSON. */
  readonly body: ProblemDetails
}

/**
 * Describes the HTTP response of a problem, with the content type `application/problem+json`.
 *
 * @param problem - A problem from `toProblemDetails`.
 * @param settings - `locale` is the language of the text, sent as `content-language`; `cacheControl` replaces `no-store`.
 * @returns A frozen status, headers and body.
 * @throws TypeError when `problem` is not a problem details object. RangeError when its status carries no body.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toProblemDetails, toProblemResponse } from "@maverickcer/error-cap/http"
 *
 * const problem = toProblemDetails(normalizeError(new Error("boom")))
 * const { status, headers, body } = toProblemResponse(problem)
 * const response = new Response(JSON.stringify(body), { status, headers })
 * ```
 * @defaultValue options `{}`, so there is no `content-language` header.
 */
export function toProblemResponse(
  problem: ProblemDetails,
  settings: ProblemResponseOptions = {},
): ProblemResponseDescriptor {
  const options = objectOf(settings)
  if (!isProblemDetails(problem)) throw new TypeError("problem must be a problem details object.")
  const { status: given, retryAfterSeconds } = ownView(problem)
  const status = checkedStatus(given)
  const headers: Record<string, string> = {
    "content-type": "application/problem+json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "content-security-policy": CONTENT_POLICY,
    "referrer-policy": "no-referrer",
  }
  const cache = cacheHeader(options.cacheControl)
  if (cache !== undefined) headers["cache-control"] = cache
  addTransportSecurity(headers, options.strictTransportSecurity)
  if (typeof options.locale === "string" && options.locale && LANGUAGE_TAG.test(options.locale))
    headers["content-language"] = headerText(options.locale)
  if (retryAfterSeconds !== undefined) headers["retry-after"] = String(retryAfterSeconds)
  return Object.freeze({ status, headers: Object.freeze(headers), body: problem })
}
