import { ownRead } from "../built/index.js"
/** Waiting helpers shared by `tryCatch` and `guard`. They read no environment and no file. */

/** The part of `AbortSignal` that tryCatch uses, so no DOM types are needed. */
export interface AbortSignalLike {
  /** True once the signal has fired. */
  readonly aborted: boolean
  /** Registers `listener` to run when the signal fires. */
  addEventListener(type: "abort", listener: () => void): void
  /** Removes a listener added with `addEventListener`. */
  removeEventListener(type: "abort", listener: () => void): void
}

export const MAX_TIMER_MS = 2_147_483_647

export function isThenable(value: unknown): value is PromiseLike<unknown> {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) return false
  try {
    return typeof Reflect.get(value, "then") === "function"
  } catch {
    // A `then` that cannot be read claimed to be a thenable and failed; the failure is reported when it is awaited.
    return true
  }
}

export interface Controller {
  readonly signal: AbortSignalLike
  abort(): void
}

export function newController(): Controller {
  try {
    // Throws where there is no AbortController.
    const Ctor = Reflect.get(globalThis, "AbortController") as new () => object
    const real = new Ctor()
    const signal = Reflect.get(real, "signal") as AbortSignalLike
    return {
      signal,
      abort: () => void Reflect.apply(Reflect.get(real, "abort") as () => void, real, []),
    }
  } catch {
    // A controller that cannot be built is treated like a missing one.
  }
  const listeners = new Set<() => void>()
  const state = { aborted: false }
  const signal: AbortSignalLike = {
    get aborted() {
      return state.aborted
    },
    addEventListener: (_t, l) => void listeners.add(l),
    removeEventListener: (_t, l) => void listeners.delete(l),
  }
  return {
    signal,
    abort: () => {
      if (state.aborted) return
      state.aborted = true
      for (const l of [...listeners]) l()
    },
  }
}

export function isSignal(value: unknown): value is AbortSignalLike {
  let shaped = false
  try {
    shaped = hasSignalShape(value)
  } catch {
    // A value that cannot be read, such as null, is not a signal.
  }
  return shaped
}

function hasSignalShape(value: unknown): boolean {
  return (
    typeof value === "object" &&
    typeof Reflect.get(value as object, "addEventListener") === "function" &&
    typeof Reflect.get(value as object, "removeEventListener") === "function" &&
    typeof Reflect.get(value as object, "aborted") === "boolean"
  )
}

const ignore = (): void => {}

/** Settles like `work`, also when its `then` returns a promise that rejects without calling either callback. */
export function adopted(work: object): Promise<unknown> {
  const then = Reflect.get(work, "then") as (
    this: unknown,
    ok: (value: unknown) => void,
    no: (reason: unknown) => void,
  ) => unknown
  return new Promise((ok, no) => {
    const returned: unknown = then.call(work, ok, no)
    if (isThenable(returned)) returned.then(undefined, no)
  })
}

/** Work that is refused is never awaited, so its failure is taken here or it would end the process. */
export function discard(work: unknown): void {
  if (!isThenable(work)) return
  try {
    void adopted(work as object).then(ignore, ignore)
  } catch {
    // Reading `then` threw, so there is nothing to wait for.
  }
}

/** `signal.aborted`, or false when there is no signal or reading it throws. */
export function isAborted(signal: AbortSignalLike | undefined): boolean {
  let aborted = false
  try {
    aborted = ownRead(Object(signal) as object, "aborted") === true
  } catch {
    // A signal that cannot be read has not fired.
  }
  return aborted
}

/** How a settled wait is turned into the caller's result type. */
export interface WaitOutcomes<R> {
  /** The work finished with `data`. */
  succeeded(data: unknown): R
  /** The work threw or rejected with `thrown`. */
  thrown(thrown: unknown): R
  /** The signal fired. */
  cancelled(): R
  /** The time limit passed. */
  timedOut(ms: number): R
  /** The runtime has no `setTimeout`. */
  noTimer(): R
}

/**
 * Waits for `value` (a thenable when `thenable` is true, or a settled value when only a signal or time limit was asked for) under `signal` and
 * `timeoutMs`, and settles once with the outcome. It never rejects. `controller` is aborted when the wait ends by
 * cancellation or timeout.
 */
function awaitOutcome<R>(
  value: unknown,
  thenable: boolean,
  signal: AbortSignalLike | undefined,
  timeoutMs: number | undefined,
  controller: Controller,
  outcomes: WaitOutcomes<R>,
): Promise<R> {
  return new Promise<R>((resolve) => {
    let timer: unknown
    const setTimer: unknown = Reflect.get(globalThis, "setTimeout")
    const clearTimer: unknown = Reflect.get(globalThis, "clearTimeout")
    let done = false
    let release = ignore
    const onAbort = (): void => stop(outcomes.cancelled())
    const finish = (r: R): void => {
      if (done) return
      done = true
      if (timer !== undefined && typeof clearTimer === "function")
        Reflect.apply(clearTimer, globalThis, [timer])
      try {
        release()
      } catch {
        // A signal that cannot be released must not stop the result from arriving.
      }
      resolve(r)
    }
    const stop = (r: R): void => {
      finish(r)
      controller.abort()
    }
    try {
      if (!thenable) {
        finish(isAborted(signal) ? outcomes.cancelled() : outcomes.succeeded(value))
        return
      }
      adopted(value as object).then(
        (data) => finish(outcomes.succeeded(data)),
        (thrown: unknown) => finish(outcomes.thrown(thrown)),
      )
      if (signal !== undefined) {
        if (isAborted(signal)) return onAbort()
        release = () => signal.removeEventListener("abort", onAbort)
        signal.addEventListener("abort", onAbort)
      }
      // Listening may have called back at once, and a timer started now would never be cleared.
      if (done) return
      const ms = Math.max(0, timeoutMs ?? Number.NaN)
      if (Number.isFinite(ms) && ms <= MAX_TIMER_MS) {
        if (typeof setTimer !== "function") return finish(outcomes.noTimer())
        timer = Reflect.apply(setTimer, globalThis, [() => stop(outcomes.timedOut(ms)), ms])
      }
    } catch (thrown) {
      finish(outcomes.thrown(thrown))
    }
  })
}

/**
 * Runs `work` (called with a context holding the controller's signal when it is a function, or taken as the value to wait for)
 * and returns `immediate` for a plain finished value, or the awaited outcome. A synchronous throw is `outcomes.thrown`,
 * returned as a promise when the caller waits.
 */
export function runWork<R>(
  work: unknown,
  isFunction: boolean,
  waits: boolean,
  signal: AbortSignalLike | undefined,
  timeoutMs: number | undefined,
  outcomes: WaitOutcomes<R>,
): R | Promise<R> {
  const controller = newController()
  let value: unknown = work
  if (isFunction) {
    value = undefined
    if (!isAborted(signal)) {
      try {
        value = (work as (context: { readonly signal: AbortSignalLike }) => unknown)({
          signal: controller.signal,
        })
      } catch (thrown) {
        const r = outcomes.thrown(thrown)
        return waits ? Promise.resolve(r) : r
      }
    }
  }
  const thenable = isThenable(value)
  if (!thenable && !waits) return outcomes.succeeded(value)
  return awaitOutcome<R>(value, thenable, signal, timeoutMs, controller, outcomes)
}
