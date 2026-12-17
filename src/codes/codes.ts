import {
  CORE_INVALID_INPUT,
  CORE_UNSUPPORTED_RUNTIME,
  isCodeSegments,
} from "../definitions/index.js"
import { err, fail, ok } from "../result/index.js"
import type { Result } from "../result/index.js"

/**
 * Tells whether `code` is a well-formed error code, `NAMESPACE.CODE`.
 *
 * @param code - Anything.
 * @param namespaces - When given, the namespace must be one of these.
 * @returns True for a well-formed code. It does not say that a definition exists.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { isErrorCode } from "@maverickcer/error-cap"
 *
 * isErrorCode("APP.MISSING") // true
 * ```
 * @defaultValue namespaces undefined, so any namespace is accepted.
 */
export function isErrorCode(
  code: unknown,
  namespaces?: readonly string[],
): code is `${string}.${string}` {
  if (typeof code !== "string") return false
  const parts = code.split(".")
  if (parts.length !== 2) return false
  const [namespace, short] = parts as [string, string]
  return (
    isCodeSegments(namespace, short) && (namespaces === undefined || namespaces.includes(namespace))
  )
}

/**
 * Cleans the base URL of your error pages: an absolute `http` or `https` URL with no query, fragment or
 * credentials. Trailing slashes are dropped.
 *
 * @param base - The URL text.
 * @returns The cleaned URL, or `CORE.INVALID_INPUT` (`CORE.UNSUPPORTED_RUNTIME` without `URL`). The error
 * never repeats the input.
 * @remarks Runtimes: any runtime with ES2022 and `URL`.
 * @example
 * ```ts
 * import { normalizeErrorsBaseUrl } from "@maverickcer/error-cap"
 *
 * declare const errorPages: string // the address of your error pages
 *
 * const [base] = normalizeErrorsBaseUrl(errorPages)
 * ```
 */
export function normalizeErrorsBaseUrl(base: string): Result<string> {
  if (typeof URL !== "function") return fail(CORE_UNSUPPORTED_RUNTIME)
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return fail(CORE_INVALID_INPUT)
  }
  const web = url.protocol === "https:" || url.protocol === "http:"
  if (
    typeof base !== "string" ||
    !web ||
    /[?#]/.test(url.href) ||
    url.username + url.password !== ""
  )
    return fail(CORE_INVALID_INPUT)
  // A loop: a pattern anchored at the end would retry from every slash.
  let end = url.href.length
  while (url.href.charAt(end - 1) === "/") end--
  return ok(url.href.slice(0, end))
}

/**
 * The docs page of an error code: the cleaned base URL, `/`, then the code.
 *
 * @param code - A well-formed code.
 * @param baseUrl - The base of your error pages.
 * @returns The URL, or the error of the part that cannot be used. A malformed code never becomes part of a URL.
 * @remarks Runtimes: any runtime with ES2022 and `URL`.
 * @example
 * ```ts
 * import { errorDocsUrl } from "@maverickcer/error-cap"
 *
 * declare const errorPages: string // the address of your error pages
 *
 * const [url] = errorDocsUrl("APP.MISSING", errorPages)
 * ```
 */
export function errorDocsUrl(code: string, baseUrl: string): Result<string> {
  if (!isErrorCode(code)) return fail(CORE_INVALID_INPUT)
  const [base, error] = normalizeErrorsBaseUrl(baseUrl)
  return error === undefined ? ok(`${base}/${code}`) : err(error)
}
