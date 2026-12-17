import { ownView } from "../built/index.js"
import { CORE_CANCELLED } from "../definitions/index.js"
import type { ErrorParser, ParserContext } from "../parsers/index.js"

/** Input for `createCancellationParser`. */
export interface CancellationParserOptions {
  /** The parser id; unique within a registry, lower-case, for example `app-cancel`. */
  readonly id: string
  /**
   * Higher runs first.
   * @defaultValue 0
   */
  readonly priority?: number
  /** Explicit structured evidence that this value is a cancellation. Never match on message text. */
  readonly isCancellation: (input: unknown, context: ParserContext) => boolean
}

/**
 * Builds a parser that maps your own cancellation evidence (for example a DOMException check) to CORE.CANCELLED.
 * Add it to a normalizer's `parsers`.
 *
 * @param options - The parser id, an optional priority and the evidence check.
 * @returns A parser that matches when `isCancellation` returns true and always yields CORE.CANCELLED.
 * @throws TypeError when the options or `isCancellation` are missing.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createCancellationParser, createNormalizer } from "@maverickcer/error-cap"
 *
 * const parser = createCancellationParser({
 *   id: "app-cancel",
 *   isCancellation: (input) => input instanceof Error && input.name === "AbortError",
 * })
 * const normalizer = createNormalizer({ parsers: [parser] })
 * ```
 */
export function createCancellationParser(options: CancellationParserOptions): ErrorParser {
  if (typeof options !== "object" || options === null)
    throw new TypeError("createCancellationParser needs options: { id, isCancellation }.")
  const given = options
  options = ownView(options)
  if (typeof options.isCancellation !== "function")
    throw new TypeError("createCancellationParser needs an isCancellation function in its options.")
  return {
    id: options.id,
    priority: options.priority ?? 0,
    contract: 1,
    match: (input, context) => Reflect.apply(options.isCancellation, given, [input, context]),
    parse: () => ({ definition: CORE_CANCELLED }),
  }
}
