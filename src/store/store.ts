import { ownView } from "../built/index.js"
import { fingerprintOf } from "../origin/index.js"
import { ERROR_LEVELS, type ErrorLevel, type NormalizedError } from "../types/index.js"

/** One row of the store: the latest error for a fingerprint plus how often it happened. */
export interface StoredError {
  /** The key that groups errors that are the same problem. */
  readonly fingerprint: string
  /** The most recent error with this fingerprint. */
  readonly error: NormalizedError
  /** How many errors share this fingerprint. */
  readonly count: number
  /** When the first error with this fingerprint arrived. Present only when a clock was given. */
  readonly firstSeen?: number
  /** When the latest error with this fingerprint arrived. Present only when a clock was given. */
  readonly lastSeen?: number
}

/** Narrows `entries` to the errors you want. Every field you set must match. */
export interface ErrorFilter {
  /** Show this level and above. `info` hides trace and debug; `error` hides user mistakes.
   * @defaultValue undefined, so every level is shown.
   */
  readonly minLevel?: ErrorLevel
  /**
   * Keep errors in this group or in a sub-group, so `payments` also matches `payments:refunds`.
   * @defaultValue undefined, so every group is shown.
   */
  readonly group?: string
  /**
   * Keep errors with this exact code.
   * @defaultValue undefined, so every code is shown.
   */
  readonly code?: string
  /**
   * Keep errors with this exact category.
   * @defaultValue undefined, so every category is shown.
   */
  readonly category?: string
}

/** Input for `createErrorStore`. */
export interface ErrorStoreOptions {
  /**
   * Most distinct fingerprints kept; the least recently seen is dropped first.
   * @defaultValue 200
   */
  readonly maxEntries?: number
  /**
   * A clock, for first and last seen. error-cap never reads the time itself.
   * @defaultValue undefined, so entries have no `firstSeen` or `lastSeen`.
   */
  readonly now?: () => number
}

/** An in-memory list of errors grouped by fingerprint, made by `createErrorStore`. */
export interface ErrorStore {
  /** The contract version. */
  readonly contract: 1
  /** Pass to `normalize`'s `hooks.onNormalized`. */
  readonly onNormalized: (error: NormalizedError) => void
  /** The stored errors that match `filter`, most recently seen first. */
  entries(filter?: ErrorFilter): readonly StoredError[]
  /** Total errors seen, including those whose entry was dropped. */
  readonly total: () => number
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe(listener: () => void): () => void
  /** Drops every entry, resets the total to zero and notifies listeners. */
  clear(): void
}

const rank = (level: ErrorLevel): number => ERROR_LEVELS.indexOf(level)

/**
 * An in-memory list of errors grouped by fingerprint, for a dev panel or dashboard. It sends nothing anywhere and
 * keeps nothing across restarts; production counting belongs to your log backend. Group by `fingerprint`, filter by
 * `level` and `groups`.
 *
 * @param options - The entry limit and an optional clock.
 * @returns A store; pass its `onNormalized` to a normalizer's hooks.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `maxEntries` is not a positive safe integer. A listener that throws is ignored.
 * @example
 * ```ts
 * import { createErrorStore, createNormalizer } from "@maverickcer/error-cap"
 *
 * const store = createErrorStore({ maxEntries: 100, now: () => Date.now() })
 * const normalizer = createNormalizer({ hooks: { onNormalized: store.onNormalized } })
 * normalizer.normalize(new Error("boom"))
 * const rows = store.entries({ minLevel: "error" })
 * ```
 */
export function createErrorStore(options: ErrorStoreOptions = {}): ErrorStore {
  const given = options
  options = ownView(options)
  const max = options.maxEntries ?? 200
  if (!Number.isSafeInteger(max) || max < 1)
    throw new TypeError("maxEntries must be a positive integer.")
  const map = new Map<string, StoredError>()
  const listeners = new Set<() => void>()
  let total = 0
  const notify = (): void => {
    for (const l of [...listeners]) {
      try {
        l()
      } catch {
        // A listener cannot break the store or the error path.
      }
    }
  }
  return {
    contract: 1,
    onNormalized(error) {
      total++
      const fingerprint = fingerprintOf(error)
      const prior = map.get(fingerprint)
      const now = options.now
      const at = now === undefined ? undefined : (Reflect.apply(now, given, []) as number)
      map.delete(fingerprint) // re-insert so insertion order is recency
      map.set(
        fingerprint,
        Object.freeze({
          fingerprint,
          error,
          count: (prior?.count ?? 0) + 1,
          ...(at !== undefined ? { firstSeen: prior?.firstSeen ?? at, lastSeen: at } : {}),
        }),
      )
      // Each error adds at most one entry, so dropping the oldest keeps the bound.
      if (map.size > max) map.delete(map.keys().next().value as string)
      notify()
    },
    entries(wanted = {}) {
      const filter = ownView(wanted)
      // -1 with no minimum, so every level passes.
      const min = rank(filter.minLevel as ErrorLevel)
      return [...map.values()]
        .filter((e) => rank(e.error.level) >= min)
        .filter(
          (e) =>
            filter.group === undefined ||
            e.error.groups.some((g) => g === filter.group || g.startsWith(`${filter.group}:`)),
        )
        .filter((e) => filter.code === undefined || e.error.identity.code === filter.code)
        .filter((e) => filter.category === undefined || e.error.category === filter.category)
        .reverse()
    },
    total: () => total,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    clear() {
      map.clear()
      total = 0
      notify()
    },
  }
}
