import { described } from "../built/index.js"
import {
  CORE_UNKNOWN,
  DefinitionRegistry,
  type DefinitionSource,
  type ErrorDefinition,
  type ErrorInit,
} from "../definitions/index.js"
import { buildError, type BuildOptions } from "../build-error/index.js"
import { DEFAULT_LIMITS } from "../limits/index.js"
import { isProblemCode, pickParameters } from "../public-data/index.js"
import { DEFAULT_REDACTION } from "../redaction/index.js"
import { Collector, newPass } from "../safe/index.js"
import type {
  NormalizedError,
  ProblemCode,
  PublicFieldProblem,
  RetryMetadata,
} from "../types/index.js"

// A year. A longer delay is not worth acting on.
const MAX_RETRY_SECONDS = 31_536_000

const own = (value: object, key: string): unknown =>
  described(Object.getOwnPropertyDescriptor(value, key), "value")

/** `value` when it is text. */
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined

/** `value` when it is a whole number from 0 to `max`, else undefined. Only a number is a safe integer. */
const delayUpTo = (value: unknown, max: number): number | undefined =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : undefined

/** The retry advice a body gives, or undefined when it gives none that can be trusted. */
function retryOf(body: object): RetryMetadata | undefined {
  const retryable = own(body, "retryable")
  const seconds = own(body, "retryAfterSeconds")
  const delay = delayUpTo(seconds, MAX_RETRY_SECONDS)
  const after = delay === undefined ? undefined : delay * 1000
  const flag = typeof retryable === "boolean" ? retryable : undefined
  if (flag === undefined && after === undefined) return undefined
  // The builder copies only the members that have a value.
  return { retryable: flag ?? "unknown", retryAfterMs: after } as RetryMetadata
}

/** The retry advice a stored error carries: a boolean flag and a delay in whole milliseconds within the same bound. */
function storedRetryOf(stored: object): RetryMetadata | undefined {
  const retryable = own(stored, "retryable")
  const ms = own(stored, "retryAfterMs")
  const after = delayUpTo(ms, MAX_RETRY_SECONDS * 1000)
  if (after === undefined) return retryOf(stored)
  const flag = typeof retryable === "boolean" ? retryable : "unknown"
  return { retryable: flag, retryAfterMs: after }
}

/**
 * The code one listed problem names: its `code`, else what its `validation.<code>` message id says. The builder
 * publishes a listed code and reads anything else as `invalid`.
 */
function problemCode(item: object): unknown {
  const code = own(item, "code")
  if (isProblemCode(code)) return code
  const messageId = textOf(own(item, "messageId"))
  return messageId?.startsWith("validation.") ? messageId.slice("validation.".length) : undefined
}

/** The field problems a body lists. The builder reduces their paths and codes to the publishable form. */
function fieldsOf(raw: unknown): PublicFieldProblem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.slice(0, 51).flatMap((item: unknown): PublicFieldProblem[] => {
    if (typeof item !== "object" || item === null) return []
    const path = own(item, "path")
    return Array.isArray(path)
      ? [{ path: path as (string | number)[], code: problemCode(item) as ProblemCode }]
      : []
  })
}

/**
 * The values of a received `parameters` record that the local definition declares and that fit their declarations.
 * Every other value is another server's text, so it never reaches a developer template or the diagnostics.
 */
/** The retry advice in the `retry` block of a stored error. */
function retryBlockOf(value: object): RetryMetadata | undefined {
  const stored = own(value, "retry")
  return typeof stored === "object" && stored !== null ? storedRetryOf(stored) : undefined
}

const declared = (raw: unknown, definition: ErrorDefinition) =>
  pickParameters(raw, definition, newPass(DEFAULT_LIMITS, DEFAULT_REDACTION), new Collector(), true)

/**
 * Turns a received problem body back into an error. The body is untrusted: all published text comes from the local
 * definition that matches `code`; `detail`, `title` and every extension are never copied into `public`. A parameter is
 * kept only when the definition declares it and the value fits.
 * An unmatched or missing code gives `CORE.UNKNOWN`, with the remote code in `diagnostics.originalCode` when it matches
 * the code grammar. `retryable` is read when it is a boolean, `retryAfterSeconds` when it is a safe integer up to one
 * year. Field problems keep identifier path segments (any other shows as `?`) and a listed code.
 *
 * @param body - A parsed response body.
 * @param sources - The definitions or catalogs that may match the body's code. The `CORE` definitions always do.
 * @returns A built error. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fromProblemDetails } from "@maverickcer/error-cap"
 *
 * const error = fromProblemDetails({ code: "CORE.TIMEOUT", status: 504 })
 * error.identity.code // "CORE.TIMEOUT"
 * ```
 */
export function fromProblemDetails(
  body: unknown,
  sources: readonly DefinitionSource[] = [],
): NormalizedError {
  try {
    const object = typeof body === "object" && body && !Array.isArray(body)
    const remote = object ? textOf(own(body, "code")) : undefined
    const found: ErrorDefinition | undefined =
      remote === undefined ? undefined : new DefinitionRegistry(sources).find(remote)
    const fields = object ? fieldsOf(own(body, "errors")) : undefined
    const parameters = found && declared(object ? own(body, "parameters") : undefined, found)
    const retry = object ? retryOf(body) : undefined
    return buildError(
      found ?? CORE_UNKNOWN,
      // The builder reads a member that is undefined as absent.
      { retry, parameters, fields: found?.audience === "user" ? fields : undefined } as ErrorInit,
      { originalCode: found === undefined ? remote : undefined } as BuildOptions,
    )
  } catch {
    return buildError(CORE_UNKNOWN)
  }
}

/**
 * Rebuilds an error that was stored or sent as JSON, or a thrown class that carries only a `code`, so a mapper will
 * publish it. All text comes from the local definition that matches `identity.code` or `code` (an alias works). A
 * parameter is kept only when the definition declares it and the value fits, field problems keep identifier path
 * segments and listed codes, and every message and other member is dropped. Anything else gives `CORE.UNKNOWN`, with the code in `diagnostics.originalCode` when it has the shape of one.
 *
 * @param value - A stored error, an error read from JSON, or a thrown class instance.
 * @param sources - The definitions or catalogs that may match. The `CORE` definitions always do.
 * @returns A built error. It never throws.
 * @remarks Runtimes: any runtime with ES2020, no Node or DOM APIs.
 * @example
 * ```ts
 * import { rebuildError } from "@maverickcer/error-cap/result"
 *
 * const error = rebuildError({ code: "CORE.TIMEOUT" })
 * ```
 */
export function rebuildError(
  value: unknown,
  sources: readonly DefinitionSource[] = [],
): NormalizedError {
  try {
    if (typeof value !== "object" || !value) return buildError(CORE_UNKNOWN)
    const identity = own(value, "identity")
    const shown = own(value, "public")
    const fromIdentity =
      typeof identity === "object" && identity !== null ? own(identity, "code") : undefined
    const code = textOf(fromIdentity) ?? textOf(own(value, "code"))
    // No definition has the code `undefined`, so a value without a code finds nothing.
    const found = new DefinitionRegistry(sources).find(code as string)
    // A serialized error keeps them in its public block; a problem body keeps them at the top.
    const holder = typeof shown === "object" && shown !== null ? shown : value
    const parameters = found && declared(own(holder, "parameters"), found)
    const fields = fieldsOf(own(holder, "fields"))
    const retry = retryBlockOf(value)
    return buildError(
      found ?? CORE_UNKNOWN,
      {
        parameters,
        fields: found?.audience === "user" ? fields : undefined,
        retry: found === undefined ? undefined : retry,
      } as ErrorInit,
      { originalCode: found === undefined ? code : undefined } as BuildOptions,
    )
  } catch {
    return buildError(CORE_UNKNOWN)
  }
}
