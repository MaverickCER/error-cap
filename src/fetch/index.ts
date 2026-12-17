import { isBuiltError, markBuilt, described, ownView, ownRead } from "../built/index.js"
import { DEFAULT_REDACTION, redactString } from "../redaction/index.js"
import {
  CORE_CANCELLED,
  CORE_TIMEOUT,
  defineError,
  ERROR_DOCS_BASE,
  type ErrorDefinition,
} from "../definitions/index.js"
import { createNormalizer, type NormalizeOptions, type Normalizer } from "../normalize/index.js"
import type { ErrorParser } from "../parsers/index.js"
import { domExceptionKind } from "../safe/index.js"
import type { JsonValue, NormalizedError } from "../types/index.js"

const NETWORK_FIXES = {
  CONNECTION_REFUSED: "Check that the service is running and listens on this host and port.",
  CONNECTION_RESET:
    "Retry; when it repeats, check proxies, load balancers and timeouts between you and the service.",
  DNS_FAILED: "Check the host name for typos and that DNS can resolve it from this machine.",
  INVALID_URL: "Check the URL: it must be absolute and well formed, with a scheme such as https.",
} as const

const net = <C extends keyof typeof NETWORK_FIXES>(
  code: C,
  publicMessage: string,
  httpStatus = 502,
): ErrorDefinition<"NETWORK", C> =>
  defineError({
    namespace: "NETWORK",
    code,
    category: "network",
    groups: ["network"],
    publicMessage,
    troubleshooting: {
      text: "We are having trouble contacting our server. Check your connection and try again later.",
      action: "check-connection",
    },
    httpStatus,
    docs: `${ERROR_DOCS_BASE}/NETWORK.${code}`,
    developerFix: NETWORK_FIXES[code],
    owner: "@maverickcer/error-cap/fetch",
  })

/**
 * The network definitions the fetch parser can return: connection refused, connection reset, DNS failure and an
 * invalid address.
 * Timeouts and cancellations use the core definitions instead.
 */
export const networkErrors = Object.freeze({
  /** The server refused the connection (ECONNREFUSED). */
  CONNECTION_REFUSED: net("CONNECTION_REFUSED", "The service could not be reached."),
  /** The connection closed early (ECONNRESET and undici socket codes). */
  CONNECTION_RESET: net("CONNECTION_RESET", "The connection was interrupted."),
  /** The host name did not resolve (ENOTFOUND and EAI_AGAIN). */
  DNS_FAILED: net("DNS_FAILED", "The service address could not be found."),
  /** The address given to `fetch` was not a valid URL (ERR_INVALID_URL). */
  INVALID_URL: net("INVALID_URL", "The service address is not valid.", 500),
})

const CODES: Readonly<Record<string, ErrorDefinition>> = {
  ECONNREFUSED: networkErrors.CONNECTION_REFUSED,
  ECONNRESET: networkErrors.CONNECTION_RESET,
  ENOTFOUND: networkErrors.DNS_FAILED,
  EAI_AGAIN: networkErrors.DNS_FAILED,
  ERR_INVALID_URL: networkErrors.INVALID_URL,
  ETIMEDOUT: CORE_TIMEOUT,
  UND_ERR_CONNECT_TIMEOUT: CORE_TIMEOUT,
  UND_ERR_HEADERS_TIMEOUT: CORE_TIMEOUT,
  UND_ERR_BODY_TIMEOUT: CORE_TIMEOUT,
  UND_ERR_SOCKET: networkErrors.CONNECTION_RESET,
  UND_ERR_CLOSED: networkErrors.CONNECTION_RESET,
  UND_ERR_ABORTED: CORE_CANCELLED,
}

// Browsers give a failed `fetch` no code. The one signal is a TypeError whose message is one of these exact
// texts (Chromium, Safari, Firefox). Nothing else is ever matched on message text.
const BROWSER_FETCH_FAILURES: ReadonlySet<unknown> = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
])
const BROWSER_FAILED: Hit = {
  code: "FAILED_TO_FETCH",
  definition: networkErrors.CONNECTION_REFUSED,
}
// An error that names itself AbortError or TimeoutError with its own `name` data property.
const BY_NAME: ReadonlyMap<unknown, Hit> = new Map([
  ["AbortError", { code: "AbortError", definition: CORE_CANCELLED }],
  ["TimeoutError", { code: "TimeoutError", definition: CORE_TIMEOUT }],
])

/** A genuine DOMException abort or timeout, read without running the value's code. */
function domHit(value: object): Hit | undefined {
  const kind = domExceptionKind(value)
  if (kind === undefined) return undefined
  return kind === "cancelled"
    ? { code: "AbortError", definition: CORE_CANCELLED }
    : { code: "TimeoutError", definition: CORE_TIMEOUT }
}

function isTypeError(value: unknown): boolean {
  try {
    return value instanceof TypeError
  } catch {
    // A value whose prototype cannot be read is not a TypeError.
  }
  return false
}

interface Hit {
  readonly code: string
  readonly definition: ErrorDefinition
}
// A map matches a key as it is, so only a string can hit and nothing inherited can.
const BY_CODE: ReadonlyMap<unknown, Hit> = new Map(
  Object.entries(CODES).map(([code, definition]): [string, Hit] => [code, { code, definition }]),
)

/** The definitions the fetch parser can return: the network definitions, the core timeout and the core cancellation. */
export type FetchDefinition =
  (typeof networkErrors)[keyof typeof networkErrors] | typeof CORE_TIMEOUT | typeof CORE_CANCELLED

/**
 * Creates a parser for network failures. It reads system and undici error codes on the error or on its direct
 * `cause`, and never reads the message. Use it for errors thrown by `fetch` or by Node's network layer.
 *
 * @param options - The parser id (default "fetch.network") and the priority (default 90, higher runs first).
 * @returns A parser to pass to `createNormalizer` in the `parsers` option.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Codes such as ETIMEDOUT map to the core timeout and UND_ERR_ABORTED maps to the core cancellation.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createFetchErrorParser } from "@maverickcer/error-cap/fetch"
 *
 * const normalizer = createNormalizer({ parsers: [createFetchErrorParser()] })
 * const failure = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })
 * console.log(normalizer.normalize(failure).identity.code) // "NETWORK.CONNECTION_REFUSED"
 * ```
 */
export function createFetchErrorParser(
  options: { readonly id?: string; readonly priority?: number } = {},
): ErrorParser<FetchDefinition> {
  options = ownView(options)
  const find = (input: unknown, ctx: Parameters<ErrorParser["match"]>[1]): Hit | undefined => {
    if (typeof input !== "object" || !input) return undefined
    const dom = domHit(input)
    if (dom !== undefined) return dom
    const props = ctx.inspect(input)
    const own = BY_CODE.get(props.get("code"))
    if (own) return own
    const named = BY_NAME.get(props.get("name"))
    if (named) return named
    if (isTypeError(input) && BROWSER_FETCH_FAILURES.has(props.get("message")))
      return BROWSER_FAILED
    const cause = props.get("cause")
    if (typeof cause !== "object" || !cause) return undefined
    return domHit(cause) ?? BY_CODE.get(ctx.inspect(cause).get("code"))
  }
  return {
    produces: [...Object.values(networkErrors), CORE_TIMEOUT, CORE_CANCELLED],
    id: options.id ?? "fetch.network",
    priority: options.priority ?? 90,
    contract: 1,
    match: (input, ctx) => find(input, ctx) !== undefined,
    parse: (input, ctx) => {
      const hit = find(input, ctx)
      return (
        hit && {
          definition: hit.definition,
          diagnostics: { source: "fetch", originalCode: hit.code },
        }
      )
    },
  }
}

/** An HTTP response that carries an error, in the minimal shape {@link normalizeHttpResponse} reads. */
export interface HttpResponseInput {
  /** The HTTP status code. It must be an integer from 100 to 599. */
  readonly status: number
  /**
   * The status text. Only the first 100 characters are kept, in diagnostics.
   * @defaultValue undefined, so no status text is recorded.
   */
  readonly statusText?: string
  /**
   * A plain record or anything with `get(name)`. Only `retry-after` is read.
   * @defaultValue undefined, so no retry delay is read.
   */
  readonly headers?:
    | Readonly<Record<string, string>>
    | {
        /** Returns the header value for a name, or null or undefined when it is absent. */
        get(name: string): string | null | undefined
      }
  /**
   * The already parsed body, for example a provider error payload.
   * @defaultValue undefined, so an empty object is normalized.
   */
  readonly body?: unknown
}

/** Options for {@link normalizeHttpResponse}. They extend the normalizer options, which are used when no `normalizer` is given. */
export interface HttpNormalizeOptions extends NormalizeOptions {
  /**
   * A normalizer to reuse. When set, the inherited normalizer options are ignored.
   * @defaultValue undefined, so a normalizer is created from the inherited options.
   */
  readonly normalizer?: Normalizer
  /**
   * A clock that returns epoch milliseconds, needed only to read a date-form Retry-After.
   * @defaultValue undefined, so a date-form Retry-After is ignored and only whole seconds are read.
   */
  readonly now?: () => number
}

function headerValue(headers: HttpResponseInput["headers"], name: string): string | undefined {
  const source = headers ?? {}
  try {
    const get = ownRead(source, "get")
    if (typeof get === "function") {
      const value: unknown = Reflect.apply(get, source, [name])
      return typeof value === "string" ? value : undefined
    }
    for (const key of Object.keys(source)) {
      if (key.toLowerCase() === name) {
        const value = described(Object.getOwnPropertyDescriptor(source, key), "value")
        return typeof value === "string" ? value : undefined
      }
    }
  } catch {
    // Headers that cannot be read give no value.
  }
  return undefined
}

// A server controls this header, so one delay is never longer than a day.
const MAX_RETRY_AFTER_MS = 86_400_000

function retryAfterMs(
  value: string | undefined,
  now: (() => number) | undefined,
): number | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  if (/^\d{1,9}$/.test(trimmed)) return Math.min(Number(trimmed) * 1000, MAX_RETRY_AFTER_MS)
  if (now === undefined) return undefined
  const at = Date.parse(trimmed)
  return Number.isNaN(at) ? undefined : Math.min(Math.max(0, at - now()), MAX_RETRY_AFTER_MS)
}

/**
 * Normalizes an HTTP response that carries an error. The status is kept as diagnostic metadata only; it never sets
 * the category or retryability. The body goes through the normalizer so provider parsers apply.
 *
 * @param given - The status, optional status text and headers, and the parsed body.
 * @param settings - A normalizer to reuse or normalizer options, plus a clock for date-form Retry-After.
 * @returns The normalized error, with the status in diagnostics and `retryAfterMs` set from the Retry-After header,
 * never more than 24 hours (86,400,000 ms) because the server controls the value.
 * A status that is not an integer from 100 to 599 is left out of the diagnostics; the error is still built.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * A Retry-After from the body's parser is kept; the header fills it only when the parser left it empty.
 * @example
 * ```ts
 * import { normalizeHttpResponse } from "@maverickcer/error-cap/fetch"
 * import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"
 *
 * const error = normalizeHttpResponse(
 *   { status: 429, headers: { "retry-after": "7" }, body: { error: { type: "rate_limit_error", doc_url: "<stripe docs url>" } } },
 *   { parsers: [createStripeErrorParser()] },
 * )
 * console.log(error.retry.retryAfterMs) // 7000
 * ```
 */
export function normalizeHttpResponse(
  given: HttpResponseInput,
  settings: HttpNormalizeOptions = {},
): NormalizedError {
  const response = ownView(
    (typeof given === "object" && given !== null ? given : {}) as Partial<HttpResponseInput>,
  )
  const options = ownView(typeof settings === "object" && settings !== null ? settings : {})
  const status = response.status
  const { normalizer, now, ...rest } = options
  const base = (normalizer ?? createNormalizer(rest)).normalize(
    response.body === undefined ? {} : response.body,
  )
  const after = retryAfterMs(headerValue(response.headers, "retry-after"), now)
  const http: Record<string, JsonValue> =
    Number.isInteger(status) && (status as number) >= 100 && (status as number) <= 599
      ? { status: status as number }
      : {}
  // The status text is the server's own, so only "full" keeps it.
  if (typeof response.statusText === "string" && options.diagnostics === "full")
    http["statusText"] = redactString(
      response.statusText.slice(0, 1000),
      options.redaction ?? DEFAULT_REDACTION,
      () => {},
    ).slice(0, 100)
  const diagnostics =
    ownRead(base, "diagnostics") === undefined
      ? undefined
      : Object.freeze({
          ...(ownRead(base, "diagnostics") as object),
          metadata: Object.freeze({
            ...((ownRead(ownRead(base, "diagnostics") as object, "metadata") as
              object | undefined) ?? {}),
            http: Object.freeze(http),
          }),
        })
  const retry =
    after !== undefined && ownView(base.retry).retryAfterMs === undefined
      ? Object.freeze({ ...base.retry, retryAfterMs: after })
      : base.retry
  const made = {
    ...base,
    ...(diagnostics !== undefined ? { diagnostics } : {}),
    retry,
  }
  // A copy loses the mark that says this library built it.
  return Object.freeze(isBuiltError(base) ? markBuilt(made) : made)
}
