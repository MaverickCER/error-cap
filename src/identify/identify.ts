import { ownRead } from "../built/index.js"
import type { ErrorDefinition } from "../definitions/index.js"
import type { NormalizedError } from "../types/index.js"

/**
 * True when `error` carries the identity of `definition`. Narrows the error's code.
 * @param error - The error from a result, or undefined.
 * @param definition - The definition to compare. Code and version must both match.
 * @returns True for a match, false for undefined or another identity.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const [order, error] = await tryCatch(() => loadOrder(id), { definitions: [notFound] })
 * if (isError(error, notFound)) return null
 * ```
 */
export function isError<D extends ErrorDefinition>(
  error: NormalizedError | undefined,
  definition: D,
): error is NormalizedError<D["identity"]["code"]> {
  return (
    error !== undefined &&
    error.identity.code === definition.identity.code &&
    error.identity.version === definition.identity.version
  )
}

/**
 * True when the error carries the identity of any of `definitions`. Narrows the error's code.
 * @param error - The error from a result, or undefined.
 * @param definitions - The definitions to compare, each by code and version.
 * @returns True when one matches, false for undefined or no match.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * if (isAnyError(error, [notFound, gone])) return null
 * ```
 */
export function isAnyError<D extends ErrorDefinition>(
  error: NormalizedError | undefined,
  definitions: readonly D[],
): error is NormalizedError<D["identity"]["code"]> {
  return error !== undefined && definitions.some((d) => isError(error, d))
}

/** What a thrown class that carries a plain `code` looks like. */
interface CodeCarrier {
  /** The code it carries. */
  readonly code: string
}

/**
 * True when `value` carries the code of `definition`, as `identity.code` or as a plain `code` (its alias counts). It
 * reads a thrown value, so a `catch` clause needs no cast, and it accepts a class released before the code scheme.
 *
 * @param value - Anything.
 * @param definition - The definition to compare.
 * @returns True for a match. It never throws.
 * @remarks Runtimes: any runtime with ES2020, no Node or DOM APIs.
 * @example
 * ```ts
 * try {
 *   run()
 * } catch (thrown) {
 *   if (hasCode(thrown, notReady)) return
 * }
 * ```
 */
export function hasCode(
  value: unknown,
  definition: ErrorDefinition,
): value is CodeCarrier | NormalizedError {
  try {
    if (typeof value !== "object") return false
    // `null` throws here.
    const identity = ownRead(value as object, "identity") as { code?: unknown } | undefined
    const code =
      typeof identity === "object" && identity !== null
        ? ownRead(identity, "code")
        : ownRead(value as object, "code")
    return (
      code === definition.identity.code ||
      (ownRead(definition, "alias") !== undefined && code === definition.alias)
    )
  } catch {
    return false
  }
}
