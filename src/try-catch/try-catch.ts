import { markPublic } from "../public-data/index.js"
import { markBuilt, ownView } from "../built/index.js"
import type { Result } from "../result/index.js"
import { discard, isSignal, isThenable, runWork, type AbortSignalLike } from "../wait/index.js"

export type { AbortSignalLike } from "../wait/index.js"
export type { Result } from "../result/index.js"
export { isAnyError, isError } from "../identify/index.js"
import { omit } from "../safe/index.js"
import type { coreErrors } from "../definitions/index.js"
import {
  CORE_CANCELLED,
  CORE_INVALID_INPUT,
  CORE_TIMEOUT,
  CORE_UNSUPPORTED_RUNTIME,
  type ErrorCatalog,
  type ErrorDefinition,
} from "../definitions/index.js"
import { createNormalizer, type NormalizeOptions, type Normalizer } from "../normalize/index.js"
import type { ErrorParser } from "../parsers/index.js"
import { ParserRegistry } from "../parsers/index.js"
import { serializeError, type SerializeOptions } from "../serialization/index.js"
import type { NormalizedError } from "../types/index.js"

/** What `work` receives when it is a function. */
export interface TryCatchContext {
  /** Fires on the caller's abort or the timeout, so the work can stop too. */
  readonly signal: AbortSignalLike
}

/** Options for {@link tryCatch}. The normalization fields come from {@link NormalizeOptions}. */
export interface TryCatchOptions extends NormalizeOptions {
  /**
   * Stops waiting with `CORE.CANCELLED` when it fires.
   * @defaultValue undefined, so there is no cancellation.
   */
  readonly signal?: AbortSignalLike
  /**
   * Stops waiting with `CORE.TIMEOUT` after this many milliseconds; negative counts as 0; above 2,147,483,647 sets no timer.
   * @defaultValue undefined, so there is no timeout.
   */
  readonly timeoutMs?: number
  /**
   * Return the public serialized form of the error instead of the in-process one. Diagnostics follow `serialize.diagnostics`.
   * @defaultValue undefined, so the in-process error is returned.
   */
  readonly serialize?: SerializeOptions
}

/** The `NAMESPACE.CODE` string of one error definition, or `never` for anything else. */
export type CodeOfDefinition<D> = D extends ErrorDefinition<infer N, infer C> ? `${N}.${C}` : never
/** The codes of one definition source: a single definition or every definition in a catalog. */
export type CodeOfSource<S> =
  S extends ErrorCatalog<string, infer E> ? CodeOfDefinition<E[keyof E]> : CodeOfDefinition<S>
/** The codes a parser registry can produce, taken from the parsers it holds. */
export type CodeOfParsers<P> = P extends ParserRegistry
  ? string
  : P extends readonly (infer Q)[]
    ? Q extends ErrorParser<infer D>
      ? ErrorDefinition extends D
        ? string
        : CodeOfDefinition<D>
      : string
    : never

/**
 * The codes an error from `tryCatch` can carry, from the options: always the unknown, cancelled and invalid-input
 * cores; the timeout and runtime cores when `timeoutMs` is set; plus every registered definition and every definition
 * a parser declares in `produces`. A parser without `produces`, or a registry, widens it to `string`.
 */
export type ErrorCodesOf<O> =
  | `CORE.${keyof typeof coreErrors & string}`
  | (O extends {
      /** Set when the options include a timeout. */
      readonly timeoutMs: number
    }
      ? "CORE.TIMEOUT" | "CORE.UNSUPPORTED_RUNTIME"
      : never)
  | (O extends {
      /** The definitions or catalogs whose codes can appear. */
      readonly definitions: readonly (infer S)[]
    }
      ? CodeOfSource<S>
      : never)
  | (O extends {
      /** The parsers, or a registry, whose declared codes can appear. */
      readonly parsers: infer P
    }
      ? CodeOfParsers<P>
      : never)

/** The error type `tryCatch` returns for options `O`: a {@link NormalizedError} whose code is {@link ErrorCodesOf}. */
export type TypedError<O> = NormalizedError<ErrorCodesOf<O>>

/** The public form of `error`, keeping as much of the caller's serialize options as still works. */
function serialized(error: NormalizedError, options: SerializeOptions): NormalizedError {
  const attempts = [
    () => options,
    () => ({ ...options, diagnostics: false }),
    // Only the redaction rules are left of the options.
    () => omit(omit(options, "diagnostics"), "limits"),
  ]
  for (const attempt of attempts) {
    try {
      return serializeError(error, attempt())
    } catch {
      // Try again with less.
    }
  }
  // The caller's rules cannot be applied to everything, so publish nothing they might have hidden: no values,
  // causes or context. The rules still apply to the rest when they can.
  const shown = markPublic(omit(omit(error.public, "parameters"), "fields"))
  const bare = { ...omit(omit(error, "aggregate"), "context"), public: shown, causes: [] }
  try {
    return serializeError(bare, omit(omit(options, "diagnostics"), "limits"))
  } catch {
    return serializeError(bare)
  }
}

/**
 * Runs `work` and returns `[data, error]`, catching every failure and returning a normalized, redacted, identified
 * error instead of an unknown one. Never throws and the promise never rejects.
 *
 * A promise or thenable, or a function returning one, gives a promise. A synchronous function gives the result itself,
 * unless `signal` or `timeoutMs` is set. A function receives `{ signal }`, which fires on the caller's abort or the
 * timeout. A thrown value goes through {@link createNormalizer} with your `definitions` and `parsers`, so the error
 * has a code, a message id and troubleshooting. error-cap does not log; pass the error to your logger.
 *
 * Limit: work a function starts and does not await cannot be caught.
 *
 * This overload takes a promise or thenable.
 * @param work - The promise or thenable to wait for.
 * @param options - Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * import { tryCatch } from "@maverickcer/error-cap"
 *
 * const ordersUrl = "/api/orders/7"
 * const [data, error] = await tryCatch(fetch(ordersUrl).then((r) => r.json()))
 * if (error) console.log(error.identity.code)
 * ```
 */
export function tryCatch<T, const O extends TryCatchOptions = Record<never, never>>(
  work: PromiseLike<T>,
  options?: O,
): Promise<Result<T, TypedError<O>>>
/**
 * Runs a synchronous function and returns the result itself, not a promise. `signal` and `timeoutMs` are not accepted
 * here, because a synchronous call cannot be interrupted.
 * @param work - The function to run. It receives `{ signal }`.
 * @param options - Definitions, parsers, redaction and `serialize`.
 * @returns `[data, undefined]` or `[undefined, error]`. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const [config, error] = tryCatch(() => JSON.parse(text) as { port: number })
 * if (!error) console.log(config.port)
 * ```
 */
export function tryCatch<
  T,
  const O extends Omit<TryCatchOptions, "signal" | "timeoutMs"> = Record<never, never>,
>(
  work: (context: TryCatchContext) => T extends PromiseLike<unknown> ? never : T,
  options?: O & { readonly signal?: never; readonly timeoutMs?: never },
): Result<T, TypedError<O>>
/**
 * Runs a function that returns a promise and waits for it. The function receives `{ signal }`, which fires on the
 * caller's abort or the timeout.
 * @param work - The function to run. Pass `signal` on to the work that can stop.
 * @param options - Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * const [order, error] = await tryCatch(() => loadOrder(id), { timeoutMs: 5_000 })
 * if (error) console.log(error.identity.code)
 * ```
 */
export function tryCatch<T, const O extends TryCatchOptions = Record<never, never>>(
  work: (context: TryCatchContext) => PromiseLike<T>,
  options?: O,
): Promise<Result<T, TypedError<O>>>
/**
 * Runs a function whose result type is not known to be a promise, when `signal` or `timeoutMs` is set. The result is
 * always a promise, because the wait may end early.
 * @param work - The function to run. It receives `{ signal }`.
 * @param options - Options that include `signal` or `timeoutMs`, plus definitions, parsers, redaction and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * const [value, error] = await tryCatch(() => readCache(key), { timeoutMs: 200 })
 * if (error) console.log(error.identity.code)
 * ```
 */
export function tryCatch<T, const O extends TryCatchOptions>(
  work: (context: TryCatchContext) => T,
  options: O & ({ readonly signal: AbortSignalLike } | { readonly timeoutMs: number }),
): Promise<Result<Awaited<T>, TypedError<O>>>
/**
 * Runs a synchronous function with options that may or may not hold a `signal` or `timeoutMs`, so the result may
 * or may not be a promise. Await it.
 */
export function tryCatch<T, const O extends TryCatchOptions>(
  work: (context: TryCatchContext) => T,
  options: O,
): Result<Awaited<T>, TypedError<O>> | Promise<Result<Awaited<T>, TypedError<O>>>
export function tryCatch(
  work: unknown,
  options?: TryCatchOptions,
): Result<unknown> | Promise<Result<unknown>> {
  let read: TryCatchOptions = ownView({})
  let unreadable = false
  try {
    read = ownView({ ...options })
  } catch {
    unreadable = true
  }
  const { signal, timeoutMs, serialize, ...normalizeOptions } = read
  let normalizer: Normalizer | undefined
  let closed: Normalizer | undefined
  // When the caller's options are invalid, nothing says what may be shown, so diagnostics are left out.
  const failClosed = (thrown: unknown): NormalizedError => {
    closed ??= createNormalizer({ diagnostics: "off" })
    return closed.normalize(thrown)
  }
  const finalize = (error: NormalizedError): NormalizedError => {
    return serialize === undefined
      ? error
      : Object.freeze(markBuilt({ ...serialized(error, serialize) }))
  }
  const thrownToError = (thrown: unknown): NormalizedError => {
    try {
      normalizer ??= createNormalizer(normalizeOptions)
      return finalize(normalizer.normalize(thrown))
    } catch {
      // Invalid normalize options are the caller's bug; the thrown value still must not escape.
      return finalize(failClosed(thrown))
    }
  }
  const coreError = (
    definition: ErrorDefinition,
    metadata: Record<string, unknown> = {},
  ): NormalizedError => {
    const thrown = definition.create({ metadata })
    try {
      // No custom parsers or definitions here, so none of them can reinterpret a core outcome.
      const kept = omit(omit(omit(normalizeOptions, "parsers"), "parser"), "definitions")
      return finalize(createNormalizer({ ...kept, includeStack: false }).normalize(thrown))
    } catch {
      return finalize(failClosed(thrown))
    }
  }
  const failed = (error: NormalizedError): Result<unknown> =>
    Object.freeze([undefined, error] as const)
  const succeeded = (data: unknown): Result<unknown> => Object.freeze([data, undefined] as const)

  const isFunction = typeof work === "function"
  const waits = signal !== undefined || timeoutMs !== undefined
  const invalid = (what: string): Result<unknown> | Promise<Result<unknown>> => {
    discard(work)
    const r = failed(coreError(CORE_INVALID_INPUT, { parameter: what }))
    return isFunction && !waits ? r : Promise.resolve(r)
  }
  if (unreadable) return invalid("options")
  if (signal !== undefined && !isSignal(signal)) return invalid("options.signal")
  if (timeoutMs !== undefined && typeof timeoutMs !== "number") return invalid("options.timeoutMs")
  if (!isFunction && !isThenable(work)) return invalid("work")

  return runWork<Result<unknown>>(work, isFunction, waits, signal, timeoutMs, {
    succeeded: (data) => succeeded(data),
    thrown: (thrown) => failed(thrownToError(thrown)),
    cancelled: () => failed(coreError(CORE_CANCELLED)),
    timedOut: (ms) => failed(coreError(CORE_TIMEOUT, { timeoutMs: ms })),
    noTimer: () => failed(coreError(CORE_UNSUPPORTED_RUNTIME, { feature: "setTimeout" })),
  })
}
