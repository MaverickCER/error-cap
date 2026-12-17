import type { TruncationKind, ResourceLimits } from "../types/index.js"

/**
 * The resource limits used when you pass none. They cap how much of a hostile or huge error is read, so
 * normalization stays bounded. Override single values with `resolveLimits`.
 */
export const DEFAULT_LIMITS: ResourceLimits = Object.freeze({
  maxCauseDepth: 5,
  maxAggregateErrors: 50,
  maxErrorNodes: 200,
  maxTraversalDepth: 6,
  maxInspectedProperties: 10_000,
  maxStringLength: 2000,
  maxMetadataEntries: 50,
  maxSerializedBytes: 65_536,
  maxValidationIssues: 50,
  maxParserExecutions: 64,
})

/**
 * Merges overrides onto the defaults. Throws TypeError for any value that is not a positive safe integer.
 *
 * @param overrides - The limits to change; leave a key out or `undefined` to keep its default.
 * @returns A frozen set of limits; the defaults themselves when `overrides` is undefined.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError for an unknown key.
 * @example
 * ```ts
 * import { resolveLimits } from "@maverickcer/error-cap"
 *
 * const limits = resolveLimits({ maxCauseDepth: 10 })
 * ```
 */
export function resolveLimits(overrides?: Partial<ResourceLimits>): ResourceLimits {
  if (overrides === undefined) return DEFAULT_LIMITS
  const merged: Record<string, number> = {}
  for (const key of Object.keys(overrides)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_LIMITS, key))
      throw new TypeError(`Unknown limit "${key}".`)
    const value: unknown = Reflect.get(overrides, key)
    if (value === undefined) continue
    if (!Number.isSafeInteger(value) || (value as number) < 1) {
      throw new TypeError(`Limit "${key}" must be a positive safe integer.`)
    }
    merged[key] = value as number
  }
  return Object.freeze({ ...DEFAULT_LIMITS, ...merged })
}

/** Every reason a truncation record may give. */
export const TRUNCATION_KINDS: ReadonlySet<string> = new Set<TruncationKind>([
  "cause-depth",
  "circular",
  "aggregate-count",
  "error-count",
  "string-length",
  "incomplete-scan",
  "metadata-entries",
  "property-limit",
  "traversal-depth",
  "inspection-failed",
  "parser-failed",
  "parser-limit",
  "redaction-failed",
  "unsafe-key",
  "validation-issues",
  "output-size",
])
