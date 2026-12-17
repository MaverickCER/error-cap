import { ownView } from "../built/index.js"
import { fileURLToPath } from "node:url"
import { DEFAULT_REDACTION, type RedactionPolicy } from "../redaction/index.js"
import { withSnippet } from "../origin/index.js"
import type { NormalizedError } from "../types/index.js"

/** Options for {@link attachSourceSnippet}. */
export interface SourceSnippetOptions {
  /**
   * The policy that redacts secrets from the snippet.
   * @defaultValue DEFAULT_REDACTION
   */
  readonly redaction?: RedactionPolicy
  /**
   * Returns the source text for a file path, for example the original source found through a source map, or
   * `undefined` for a file you will not show. A stack is text and can name any path, so this entry opens no file
   * itself: your reader decides which paths are source files.
   */
  readonly read: (file: string) => Promise<string | undefined>
}

/**
 * Adds the 100 characters before and after the exact character that triggered the error, taken from the file named in
 * the error's origin. The text comes from your `read` function, so this entry opens no file itself. A forged stack can name
 * any path, so your `read` decides which paths it serves. Never throws; a `read` that fails or finds nothing returns the error unchanged. Meant for
 * development and the dev panel: in production the file is usually a bundle.
 *
 * @param error - The normalized error whose origin names the file.
 * @param options - Your `read` function and a redaction policy.
 * @returns The error with a snippet in its origin, or the same error when there is no origin or no text.
 * @remarks Runtimes: Node.js only.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { attachSourceSnippet } from "@maverickcer/error-cap/node"
 *
 * const read = async (file: string) => (file.endsWith(".ts") ? readFile(file, "utf8") : undefined)
 * const error = await attachSourceSnippet(normalizeError(new Error("boom")), { read })
 * console.log(error.diagnostics?.origin?.file)
 * ```
 */
export async function attachSourceSnippet(
  error: NormalizedError,
  options: SourceSnippetOptions,
): Promise<NormalizedError> {
  const given = options
  options = ownView(options)
  const origin = ownView(ownView(error).diagnostics)?.origin
  if (origin === undefined) return error
  const { file } = origin
  try {
    const path = file.startsWith("file:") ? fileURLToPath(file) : file
    const source = await (Reflect.apply(options.read, given, [path]) as ReturnType<
      typeof options.read
    >)
    // Empty text holds no position, so a reader that finds nothing leaves the error as it is.
    return withSnippet(error, source ?? "", options.redaction ?? DEFAULT_REDACTION)
  } catch {
    // Also reached without a `read` function: the error is returned as it is.
    return error
  }
}
