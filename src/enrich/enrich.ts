import { keepMark, ownView } from "../built/index.js"
import { mergeContext, parseContext, type ContextConflict } from "../context/index.js"
import { resolveLimits } from "../limits/index.js"
import { DEFAULT_REDACTION, type RedactionPolicy } from "../redaction/index.js"
import { Collector, newPass } from "../safe/index.js"
import type { ErrorContext, NormalizedError, ResourceLimits } from "../types/index.js"

/** Input for `enrichError`. */
export interface EnrichOptions {
  /**
   * What to do when a key already holds a different value.
   * @defaultValue "keep", so the existing trusted value wins.
   */
  readonly conflict?: ContextConflict
  /**
   * Overrides for the resource limits applied to the new context values.
   * @defaultValue DEFAULT_LIMITS
   */
  readonly limits?: Partial<ResourceLimits>
  /**
   * Redaction applied to the new context values.
   * @defaultValue DEFAULT_REDACTION
   */
  readonly redaction?: RedactionPolicy
}

/**
 * Returns a copy of `error` with extra trusted context. Identity, category, retry and causes are untouched, and the
 * original object is not mutated. Values pass through the same redaction as everything else.
 *
 * @param error - The normalized error to copy.
 * @param context - The extra context: known string fields and an ISO 8601 timestamp (a time of day needs `Z` or an offset).
 * @param options - The conflict rule, limits and redaction.
 * @returns A frozen copy of `error` with the merged context.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `context` has an unknown key, a non-string value or a bad timestamp.
 * @example
 * ```ts
 * import { enrichError, normalizeError } from "@maverickcer/error-cap"
 *
 * const error = normalizeError(new Error("boom"))
 * const enriched = enrichError(error, { requestId: "req-42", operation: "checkout" })
 * ```
 */
export function enrichError(
  error: NormalizedError,
  context: ErrorContext,
  options: EnrichOptions = {},
): NormalizedError {
  options = ownView(options)
  const pass = newPass(resolveLimits(options.limits), options.redaction ?? DEFAULT_REDACTION)
  const incoming = parseContext(context, pass, new Collector())
  if (incoming === undefined)
    throw new TypeError("Invalid context: use only known string fields and an ISO timestamp.")
  return keepMark(error, {
    ...error,
    context: mergeContext(ownView(error).context, incoming, options.conflict),
  })
}
