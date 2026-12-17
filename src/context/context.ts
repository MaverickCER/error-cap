import { isData, define, ownView } from "../built/index.js"
import type { ErrorContext } from "../types/index.js"
import { cleanString, Collector, type Pass } from "../safe/index.js"

const CONTEXT_KEYS = [
  "feature",
  "package",
  "domain",
  "operation",
  "provider",
  "requestId",
  "correlationId",
  "traceId",
  "resourceId",
  "timestamp",
] as const

// The value is not redacted, so only the ISO 8601 shape is accepted: `Date.parse` alone allows free text.
const ISO_8601 = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/

const isTimestamp = (text: string): boolean =>
  ISO_8601.test(text) && !Number.isNaN(Date.parse(text))

/**
 * Validates and cleans a context object. Returns undefined when it is not a valid context (unknown key, non-string, bad timestamp).
 *
 * @param value - The candidate context.
 * @param pass - The limits and redaction for this call.
 * @param c - Collects what the cleaning dropped.
 * @returns A frozen context, or undefined when `value` is invalid.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 */
export function parseContext(value: unknown, pass: Pass, c: Collector): ErrorContext | undefined {
  if (typeof value !== "object" || Array.isArray(value)) return undefined
  const out: Record<string, string> = {}
  let keys: string[]
  try {
    // Throws for `null`.
    keys = Object.keys(value as object)
  } catch {
    return undefined
  }
  for (const key of keys) {
    if (!(CONTEXT_KEYS as readonly string[]).includes(key)) return undefined
    let raw: unknown
    try {
      // A missing descriptor, which only a Proxy can cause, makes `in` throw.
      const descriptor = Object.getOwnPropertyDescriptor(value, key) as PropertyDescriptor
      if (!isData(descriptor)) return undefined
      raw = descriptor.value
    } catch {
      return undefined
    }
    if (raw === undefined) continue
    if (typeof raw !== "string" || raw === "") return undefined
    if (key === "timestamp" && !isTimestamp(raw)) return undefined
    const cleaned = key === "timestamp" ? raw : cleanString(raw, pass, c, `context.${key}`)
    // An empty replacement can leave nothing, and an empty field would make the context invalid.
    if (cleaned === "") continue
    define(out, key, { value: cleaned, enumerable: true })
  }
  return Object.freeze(out)
}

/**
 * How `mergeContext` treats a key that already holds a different value. `keep` leaves the existing value, `replace`
 * takes the new one and `throw` raises an error.
 */
export type ContextConflict = "keep" | "replace" | "throw"

/**
 * Returns a new error with extra context. Existing context keeps precedence unless `conflict` is "replace". The
 * original error is never changed, and classification is never touched.
 *
 * @param existing - The context already on the error, if any.
 * @param incoming - The context to add.
 * @param conflict - What to do when a key differs.
 * @returns A frozen merged context.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws an Error when `conflict` is "throw" and a key differs.
 */
export function mergeContext(
  existing: ErrorContext | undefined,
  incoming: ErrorContext,
  conflict?: ContextConflict,
): ErrorContext {
  const merged: Record<string, string> = { ...(existing ?? {}) }
  for (const key of CONTEXT_KEYS) {
    const next = ownView(incoming)[key]
    if (next === undefined) continue
    const current = ownView(merged)[key]
    if (current === undefined || conflict === "replace") merged[key] = next
    else if (current !== next && conflict === "throw")
      throw new Error(`Context "${key}" is already set to a different value.`)
  }
  return Object.freeze(merged)
}
