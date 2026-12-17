import {
  CORE_CALLBACK_FAILED,
  CORE_INTERNAL_DEFECT,
  CORE_INVALID_INPUT,
  type ErrorDefinition,
  type ErrorInit,
} from "../definitions/index.js"
import { isNormalizedError, ownView } from "../built/index.js"
import { builderOptions, buildError } from "../build-error/index.js"
import type { RedactionPolicy } from "../redaction/index.js"
import { ignoreRejection } from "../safe/index.js"
import type { ErrorContext, NormalizedError, ResourceLimits } from "../types/index.js"

/** `[data, undefined]` on success, `[undefined, error]` on failure. Check `error`, never `data`. */
export type Result<T, E = NormalizedError> =
  readonly [data: T, error: undefined] | readonly [data: undefined, error: E]

const failure = <E>(error: E): readonly [data: undefined, error: E] =>
  Object.freeze([undefined, error] as const)

/** A successful pair, or undefined when `result` is not a readable pair. */
function read(result: unknown): { readonly data: unknown; readonly failed: boolean } | undefined {
  let pair: { readonly data: unknown; readonly failed: boolean } | undefined
  try {
    if (Array.isArray(result) && result.length === 2) {
      const error: unknown = result[1]
      // A promise as the error is a mistake; take its rejection so it does not go unhandled.
      ignoreRejection(error)
      pair = { data: result[0] as unknown, failed: error !== undefined }
    }
  } catch {
    // A result that cannot be read is not a pair.
  }
  return pair
}

/**
 * Builds a success pair.
 *
 * @param data - The success value. Any value, including `undefined`; it is neither copied nor read.
 * @returns A frozen `[data, undefined]`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { ok } from "@maverickcer/error-cap"
 *
 * const [data] = ok(42)
 * ```
 */
export function ok<T>(data: T): readonly [data: T, error: undefined] {
  return Object.freeze([data, undefined] as const)
}

/**
 * Builds a failure pair from an error you already have, such as one from `normalizeError`.
 *
 * @param error - The normalized error.
 * @returns A frozen `[undefined, error]`. Anything that is not a normalized error gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { err, normalizeError } from "@maverickcer/error-cap"
 *
 * const [, error] = err(normalizeError(new Error("boom")))
 * ```
 */
export function err<E extends NormalizedError>(error: E): readonly [data: undefined, error: E] {
  if (isNormalizedError(error)) return failure(error)
  return invalidInput("error", "a normalized error") as unknown as readonly [
    data: undefined,
    error: E,
  ]
}

/** Options for {@link fail} and the other calls that build an error from your own code. */
export interface FailOptions {
  /**
   * Trusted, explicitly supplied context for the error.
   * @defaultValue No context.
   */
  readonly context?: ErrorContext
  /**
   * Extra dashboard groups, `package` or `package:feature`.
   * @defaultValue No extra groups.
   */
  readonly groups?: readonly string[]
  /**
   * Extra redaction on top of the mandatory baseline.
   * @defaultValue The default redaction policy.
   */
  readonly redaction?: RedactionPolicy
  /**
   * "authored" keeps text your definitions and calls wrote, `metadata`, and each cause's type name and `code` (the code
   * only when it matches `^[A-Za-z0-9_.:-]{1,64}$`, after redaction). "off" builds no `diagnostics` block on the
   * error, its causes or its aggregate children.
   * @defaultValue "authored"
   */
  readonly diagnostics?: "authored" | "off"
  /**
   * Bounds, such as `maxAggregateErrors` for a long list of problems.
   * @defaultValue DEFAULT_LIMITS
   */
  readonly limits?: Partial<ResourceLimits>
  /**
   * How to read `init.cause`. The default keeps only its type name and `code`: never its message or stack. An app that
   * wants more passes its normalizer: `(thrown) => normalizer.normalize(thrown)`.
   * @defaultValue undefined, so only the type name and code are kept.
   */
  readonly normalizeCause?: (thrown: unknown) => NormalizedError
  /**
   * Called once with the finished error. A throw is ignored.
   * @defaultValue No callback.
   */
  readonly onError?: (error: NormalizedError) => void
}

/** Stands in for a cause reader or a callback that was not init: it reads and does nothing. */
const unused = (): void => {}

/** Runs the caller's cause reader. Anything it cannot read stays raw, so the default rule still applies. */
function readCause(init: ErrorInit | undefined, options: FailOptions): ErrorInit | undefined {
  const { normalizeCause = unused } = options
  init = ownView(init)
  if (init === undefined || init.cause === undefined) return init
  try {
    // A reader that is no function throws here, and the cause stays raw.
    const read: unknown = normalizeCause(init.cause)
    return { ...init, cause: isNormalizedError(read) ? read : init.cause }
  } catch {
    return init
  }
}

/**
 * Builds a failure pair from one of your definitions, without throwing anything.
 *
 * @param definition - The definition from `defineError`.
 * @param init - The parameters, fields, metadata, cause or fix of this occurrence.
 * @param options - The context, redaction, diagnostics level and limits. The definition is registered for you.
 * @returns A frozen `[undefined, error]` whose code is the definition's. Nothing of the cause but its type and code
 *   is kept unless `options.normalizeCause` reads it.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { defineError, fail } from "@maverickcer/error-cap"
 *
 * const Missing = defineError({
 *   namespace: "APP",
 *   code: "MISSING",
 *   category: "not-found",
 *   publicMessage: "No such order.",
 *   troubleshooting: null,
 * })
 * const [, error] = fail(Missing, { metadata: { orderId: "o1" } })
 * ```
 */
export function fail<N extends string, C extends string>(
  definition: ErrorDefinition<N, C>,
  init?: ErrorInit,
  options: FailOptions = {},
): readonly [data: undefined, error: NormalizedError<`${N}.${C}`>] {
  const given = options
  options = ownView(options)
  const error = buildError(definition, readCause(init, options), builderOptions(options))
  try {
    ignoreRejection(Reflect.apply(options.onError ?? unused, given, [error]))
  } catch {
    // A callback cannot change the result.
  }
  return failure(error as NormalizedError<`${N}.${C}`>)
}

/**
 * The failure pair for a call that got input it cannot use: `CORE.INVALID_INPUT`, with the parameter name and what
 * was expected in the server-side metadata and the fix.
 *
 * @param parameter - The name of the parameter that was wrong, for example `"options.signal"`.
 * @param expected - What it should have been, for example `"an AbortSignal"`.
 * @param options - The same options as {@link fail}.
 * @returns A frozen `[undefined, error]` with the code `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { invalidInput } from "@maverickcer/error-cap"
 *
 * const [, error] = invalidInput("limit", "a positive integer")
 * ```
 */
export function invalidInput(
  parameter: string,
  expected: string,
  options?: FailOptions,
): readonly [data: undefined, error: NormalizedError<"CORE.INVALID_INPUT">] {
  return fail(
    CORE_INVALID_INPUT,
    {
      metadata: { parameter, expected },
      fix: `Pass ${expected} as "${parameter}".`,
    },
    options,
  )
}

/**
 * The failure pair for a defect in a package itself: a state its own code rules out.
 *
 * @param thrown - What was caught, if anything. It becomes the cause.
 * @returns A frozen `[undefined, error]` with the code `CORE.INTERNAL_DEFECT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect } from "@maverickcer/error-cap"
 *
 * const [, error] = internalDefect()
 * ```
 */
export function internalDefect(
  thrown?: unknown,
  options?: FailOptions,
): readonly [data: undefined, error: NormalizedError<"CORE.INTERNAL_DEFECT">] {
  return fail(CORE_INTERNAL_DEFECT, { cause: thrown }, options)
}

/**
 * Tells whether a result is a success.
 *
 * @param result - A `Result`.
 * @returns True when the error half is `undefined`. False for anything that is not a pair.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { isOk, ok } from "@maverickcer/error-cap"
 *
 * isOk(ok(1)) // true
 * ```
 */
export function isOk<T, E>(result: Result<T, E>): result is readonly [data: T, error: undefined] {
  return read(result)?.failed === false
}

/**
 * Tells whether a result is a failure.
 *
 * @param result - A `Result`.
 * @returns True when the error half is set. False for anything that is not a pair.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect, isErr } from "@maverickcer/error-cap"
 *
 * isErr(internalDefect()) // true
 * ```
 */
export function isErr<T, E>(result: Result<T, E>): result is readonly [data: undefined, error: E] {
  return read(result)?.failed === true
}

/**
 * The data of a success, or `fallback` for a failure.
 *
 * @param result - A `Result`.
 * @param fallback - What to give when there is no data.
 * @returns The data or the fallback.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect, unwrapOr } from "@maverickcer/error-cap"
 *
 * unwrapOr(internalDefect(), 0) // 0
 * ```
 */
export function unwrapOr<T, E, F>(result: Result<T, E>, fallback: F): T | F {
  const pair = read(result)
  return pair?.failed === false ? (pair.data as T) : fallback
}

/** The data type of a success pair. */
export type OkOf<R> = R extends readonly [data: infer T, error: undefined] ? T : never
/** The error type of a failure pair. */
export type ErrOf<R> = R extends readonly [data: undefined, error: infer E]
  ? E extends undefined
    ? never
    : E
  : never

/**
 * Every value in order, or the first failure.
 *
 * @param results - Result pairs, for example from several calls of your own.
 * @returns A success pair of the data in order, or the first failure pair. A thing that is not a pair gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { all, ok } from "@maverickcer/error-cap"
 *
 * const [values] = all([ok(1), ok("a")])
 * ```
 */
export function all<const R extends readonly Result<unknown, NormalizedError>[]>(
  results: R,
): Result<
  { -readonly [K in keyof R]: OkOf<R[K]> },
  ErrOf<R[number]> | NormalizedError<"CORE.INVALID_INPUT">
> {
  const values: unknown[] = []
  if (!Array.isArray(results)) return invalidInput("results", "a list of result pairs")
  for (const result of results as readonly unknown[]) {
    const pair = read(result)
    if (pair === undefined) return invalidInput("results", "a list of result pairs")
    if (pair.failed) return result as never
    values.push(pair.data)
  }
  return ok(values) as never
}

/**
 * Runs `ok` or `err` for a result.
 *
 * @param result - A result pair.
 * @param handlers - What to run for each half. A handler that throws gives `CORE.CALLBACK_FAILED`.
 * @returns A success pair of what the handler returned. A thing that is not a pair gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { match, ok } from "@maverickcer/error-cap"
 *
 * const [text] = match(ok(2), { ok: (n) => `n=${n}`, err: () => "failed" })
 * ```
 */
export function match<const R extends Result<unknown, NormalizedError>, A, B>(
  result: R,
  handlers: { readonly ok: (data: OkOf<R>) => A; readonly err: (error: ErrOf<R>) => B },
): Result<A | B, NormalizedError<"CORE.INVALID_INPUT" | "CORE.CALLBACK_FAILED">> {
  const pair = read(result)
  if (pair === undefined) return invalidInput("result", "a result pair")
  try {
    return ok(
      pair.failed
        ? handlers.err((result as readonly unknown[])[1] as ErrOf<R>)
        : handlers.ok(pair.data as OkOf<R>),
    )
  } catch (thrown) {
    return fail(CORE_CALLBACK_FAILED, { cause: thrown })
  }
}
