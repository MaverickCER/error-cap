import { ownView } from "../built/index.js"
import { builderOptions, buildError } from "../build-error/index.js"
import {
  CORE_CANCELLED,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  CORE_UNSUPPORTED_RUNTIME,
  isErrorDefinition,
  type ErrorDefinition,
  type ErrorInit,
} from "../definitions/index.js"
import { invalidInput, type FailOptions, type Result } from "../result/index.js"
import { ignoreRejection } from "../safe/index.js"
import type { NormalizedError } from "../types/index.js"
import { discard, isSignal, isThenable, runWork, type AbortSignalLike } from "../wait/index.js"

/** Options for {@link guard}: the options of {@link fail}, a signal, a time limit and the code a throw gets. */
export type GuardOptions = FailOptions & {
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
   * The definition a throw or rejection gets, such as a package's own `STORE_FAILED`. The thrown value's type name and
   * `code` go to the diagnostics, never its text.
   * @defaultValue `CORE.UNKNOWN`
   */
  readonly definition?: ErrorDefinition
}

/** What `work` receives. */
interface GuardContext {
  readonly signal?: AbortSignalLike
}

function readOptions(options: unknown): GuardOptions | undefined {
  try {
    return { ...(options as GuardOptions) }
  } catch {
    // Options that cannot be read are reported by the caller.
  }
  return undefined
}

/** Stands in for a callback that was not given. */
const unheard = (): void => {}

/** The first argument that cannot be used, as `[name, expected]`, or undefined when all can. */
function argumentProblem(
  optionsRead: boolean,
  signal: unknown,
  timeoutMs: unknown,
  work: unknown,
): readonly [string, string] | undefined {
  if (!optionsRead) return ["options", "an object"]
  if (signal !== undefined && !isSignal(signal)) return ["options.signal", "an AbortSignal"]
  if (timeoutMs !== undefined && typeof timeoutMs !== "number")
    return ["options.timeoutMs", "a number"]
  if (typeof work !== "function" && !isThenable(work)) return ["work", "a function or a promise"]
  return undefined
}

/**
 * The small guarded call: runs `work` and returns `[data, error]`. A throw or rejection gives `CORE.UNKNOWN` (or the
 * `definition` you name) with the thrown value's type and `code` only; a fired signal gives `CORE.CANCELLED`; a passed
 * timeout gives `CORE.TIMEOUT`. It never throws and the promise never rejects. Work that returns no promise, with no
 * `signal` and no `timeoutMs`, stays synchronous. It loads no normalizer, so it is safe for a browser bundle.
 *
 * @param work - The function to run. It receives a `signal` that fires on cancellation or timeout.
 * @param options - The options of `fail`, a `signal`, `timeoutMs` and `definition`.
 * @returns The result pair, or a promise of it when `work` is async or a signal or time limit is given.
 * @remarks Runtimes: any runtime with ES2020. `setTimeout` is read only when `timeoutMs` is set.
 * @example
 * ```ts
 * import { guard } from "@maverickcer/error-cap/result"
 *
 * const [value, error] = await guard(async ({ signal }) => fetchValue(signal), { timeoutMs: 5000 })
 * ```
 */
export function guard<T>(
  work: (context: GuardContext) => PromiseLike<T>,
  options?: GuardOptions,
): Promise<Result<T>>
export function guard<T>(
  work: () => T extends PromiseLike<unknown> ? never : T,
  options?: FailOptions & { readonly definition?: ErrorDefinition },
): Result<T>
export function guard<T>(
  work: (context: GuardContext) => T | PromiseLike<T>,
  options?: GuardOptions,
): Promise<Result<T>>
export function guard(
  work: unknown,
  options?: GuardOptions,
): Result<unknown> | Promise<Result<unknown>> {
  const read = readOptions(options)
  // Spread again, so unreadable options, which are undefined here, give an empty object.
  const { signal, timeoutMs, onError = unheard, definition: named, ...rest } = ownView({ ...read })
  const build = builderOptions(rest)
  const made = (
    definition: ErrorDefinition,
    init: ErrorInit,
    ...thrown: [] | [unknown]
  ): NormalizedError =>
    buildError(definition, init, thrown.length === 0 ? build : { ...build, thrown: thrown[0] })
  const failed = (error: NormalizedError): Result<unknown> => {
    try {
      ignoreRejection(onError(error))
    } catch {
      // A callback cannot change the result.
    }
    return Object.freeze([undefined, error] as const)
  }
  const succeeded = (data: unknown): Result<unknown> => Object.freeze([data, undefined] as const)
  const thrownFailure = (thrown: unknown): Result<unknown> =>
    failed(made(isErrorDefinition(named) ? named : CORE_UNKNOWN, {}, thrown))
  const isFunction = typeof work === "function"
  const waits = signal !== undefined || timeoutMs !== undefined
  const invalid = (what: string, expected: string): Result<unknown> | Promise<Result<unknown>> => {
    discard(work)
    const r = failed(invalidInput(what, expected, rest)[1])
    return isFunction && !waits ? r : Promise.resolve(r)
  }
  const problem = argumentProblem(read !== undefined, signal, timeoutMs, work)
  if (problem !== undefined) return invalid(problem[0], problem[1])

  return runWork<Result<unknown>>(work, isFunction, waits, signal, timeoutMs, {
    succeeded: (data) => succeeded(data),
    thrown: (thrown) => thrownFailure(thrown),
    cancelled: () => failed(made(CORE_CANCELLED, {})),
    timedOut: (ms) => failed(made(CORE_TIMEOUT, { metadata: { timeoutMs: ms } })),
    noTimer: () => failed(made(CORE_UNSUPPORTED_RUNTIME, { metadata: { feature: "setTimeout" } })),
  })
}
