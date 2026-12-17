import { isBuiltError, ownView } from "../built/index.js"
import type { NormalizedError } from "../types/index.js"

/**
 * The OpenTelemetry attributes of an error: `error.type` is the code. With `exception`, also `exception.type`,
 * `exception.message` and `exception.stacktrace`, each only when the error holds it. error-cap sends nothing itself:
 * pass the result to your own span or log record. A value that is not a built error gives `CORE.UNKNOWN`.
 *
 * @param error - A built error.
 * @param options - `exception: true` adds the `exception.*` attributes.
 * @returns A frozen record of strings.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, toOtelAttributes } from "@maverickcer/error-cap"
 *
 * toOtelAttributes(normalizeError(new Error("x"))) // { "error.type": "CORE.UNKNOWN" }
 * ```
 */
export function toOtelAttributes(
  error: NormalizedError,
  options: { readonly exception?: boolean } = {},
): Readonly<Record<string, string>> {
  const shown = isBuiltError(error) ? error : undefined
  const out: Record<string, string> = { "error.type": shown?.identity.code ?? "CORE.UNKNOWN" }
  if (ownView(options).exception === true && shown !== undefined) {
    const d = ownView(ownView(shown).diagnostics)
    if (d?.thrownType !== undefined) out["exception.type"] = d.thrownType
    const message = d?.message ?? undefined
    if (message !== undefined) out["exception.message"] = message
    if (d?.stack !== undefined) out["exception.stacktrace"] = d.stack
  }
  return Object.freeze(out)
}
