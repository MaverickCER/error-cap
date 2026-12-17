import { keepMark, ownRead, ownView } from "../built/index.js"
import {
  applySpans,
  findSecrets,
  redactString,
  DEFAULT_REDACTION,
  type RedactionPolicy,
} from "../redaction/index.js"
import type { ErrorOrigin, NormalizedError, SourceSnippet } from "../types/index.js"

/** The characters kept on each side of the triggering character. */
export const SNIPPET_RADIUS = 100

interface Frame {
  readonly fn: string | undefined
  readonly file: string
  readonly line: number
  readonly column: number
}

// Frames are split by hand: a pattern for the whole line backtracks badly on hostile text.
const POSITION = /:(\d+):(\d+)$/

function frame(
  text: string,
  fn: string | undefined,
  line: string | undefined,
  column: string | undefined,
): Frame {
  return { fn, file: text, line: Number(line), column: Number(column) }
}

function v8Frame(raw: string): Frame | undefined {
  const text = raw.trim()
  if (!text.startsWith("at ")) return undefined
  const wrapped = text.endsWith(")")
  let body = (wrapped ? text.slice(3, -1) : text.slice(3)).trim()
  if (body.startsWith("async ")) body = body.slice(6)
  const m = POSITION.exec(body)
  if (m === null) return undefined
  const head = body.slice(0, m.index)
  const open = wrapped ? head.indexOf(" (") : -1
  const fn = open === -1 ? undefined : head.slice(0, open).trim()
  const bare = wrapped && head.startsWith("(") ? head.slice(1) : head
  const file = open === -1 ? bare : head.slice(open + 2)
  return file === "" ? undefined : frame(file, fn, m[1], m[2])
}

function geckoFrame(raw: string): Frame | undefined {
  const text = raw.trim()
  const m = POSITION.exec(text)
  if (m === null) return undefined
  const head = text.slice(0, m.index)
  const at = head.indexOf("@")
  const fn = head.slice(0, at)
  const file = head.slice(at + 1)
  // An empty file needs no check: it does not look like a source file, so it is skipped later.
  return at === -1 ? undefined : frame(file, fn, m[1], m[2])
}

/** A stack can claim any position, and only a real one can be serialized. */
const isPosition = (n: number): boolean => Number.isSafeInteger(n) && n >= 1

/** The unbroken block of frames at the end. Anything before it is the message, which may imitate a frame. */
function lastFrames(lines: readonly string[]): readonly string[] {
  const isFrame = (line: string): boolean => line.trimStart().startsWith("at ")
  const block: string[] = []
  for (const line of [...lines].reverse()) {
    if (isFrame(line)) block.push(line)
    else if (block.length > 0) break
  }
  return block.reverse()
}

const SOURCE_FILE = /[\\/]|\.[cm]?[jt]sx?$/

function skippable(file: string): boolean {
  return (
    file.includes("node_modules") ||
    file.startsWith("node:") ||
    file.includes("(native)") ||
    file.startsWith("native") ||
    // An eval frame names no file of yours; the frame that called it does.
    file.startsWith("eval at") ||
    file === "<anonymous>"
  )
}

/**
 * Finds the first stack frame outside `node_modules` and the runtime, so you know which of your files threw.
 * Reads V8, Firefox and Safari stack formats. Pure string work; reads no files.
 *
 * @param stack - The stack text, such as `error.stack`. Only the first 200 lines are read, each cut at 2000 characters.
 * @param policy - Redaction applied to the file and function names. The file is cut at 500 characters, the function at 200.
 * @returns The frozen origin with `file`, `line`, `column` and, when named, `function`. Undefined when no frame is usable.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { parseOrigin } from "@maverickcer/error-cap"
 *
 * const origin = parseOrigin(new Error("boom").stack ?? "")
 * console.log(origin?.file, origin?.line)
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export function parseOrigin(
  stack: string,
  policy: RedactionPolicy = DEFAULT_REDACTION,
): ErrorOrigin | undefined {
  const lines = stack.split("\n", 200)
  // A V8 stack marks every frame with "at", so no other line in it, such as part of the message, is a frame.
  const v8 = lines.some((line) => v8Frame(line.slice(0, 2000)) !== undefined)
  const parse = v8 ? v8Frame : geckoFrame
  for (const raw of v8 ? lastFrames(lines) : lines) {
    const found = parse(raw.slice(0, 2000))
    if (found === undefined || skippable(found.file)) continue
    // Text such as "name@example.com:1:2" has the shape of a frame but names no file.
    if (!v8 && !SOURCE_FILE.test(found.file)) continue
    const { file, fn, line, column } = found
    if (!isPosition(line) || !isPosition(column)) continue
    const out: { file: string; line: number; column: number; function?: string } = {
      file: redactString(file, policy, () => undefined).slice(0, 500),
      line,
      column,
    }
    if (fn !== undefined && fn !== "" && fn !== "<anonymous>")
      out.function = redactString(fn, policy, () => undefined).slice(0, 200)
    return Object.freeze(out)
  }
  return undefined
}

// Wide enough that a long key or token around the position is seen whole.
const REDACTION_MARGIN = 10_000
// Room for a name and its separator before the value.
const LEAD_IN = 100

/** How far back the window may move to find where a run of text starts. */
const MAX_REACH_BACK = 65_536

/**
 * Where to start reading so that a secret is seen together with the name in front of it: the start of the
 * unbroken run at `from`. Undefined when the window cannot hold that, or starts inside a private key.
 */
function windowStart(source: string, from: number): number | undefined {
  // One character more than the reach, so a run that is too long shows as such.
  const behind = source.slice(Math.max(0, from - MAX_REACH_BACK - 1), from)
  const run = String(behind.split(/\s/).pop())
  if (run.length > MAX_REACH_BACK) return undefined
  // The name may be separated from its value by a space, as in `token = "…"`.
  const start = Math.max(0, from - run.length - LEAD_IN)
  const begin = source.lastIndexOf("-----BEGIN", start)
  // Without a header `begin` is -1, and the text read below then cannot name a private key.
  if (begin === start) return start
  const end = source.indexOf("-----END", begin)
  const key = source.slice(begin, begin + 60).includes("PRIVATE KEY")
  return key && (end === -1 || end + 60 > start) ? undefined : start
}

/**
 * Cuts the source text around one position, so a developer sees exactly what ran. Secrets in the text are redacted.
 * The character at the position is in `at`, unless it is part of something redacted.
 *
 * @param source - The full text of the file named by the origin.
 * @param line - The 1-based line, as in a stack frame.
 * @param column - The 1-based column, as in a stack frame.
 * @param policy - Redaction applied to the text before and after the position.
 * @param radius - Characters kept on each side of the position.
 * @returns The frozen snippet with `before`, `at` and `after`. Undefined when the position is not a safe integer of 1 or more, or lies outside the text.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { extractSnippet, renderSnippet } from "@maverickcer/error-cap"
 *
 * const snippet = extractSnippet("const a = 1\nthrow new Error(x)", 2, 7)
 * if (snippet !== undefined) console.log(renderSnippet(snippet))
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 * @defaultValue radius 100, the value of `SNIPPET_RADIUS`.
 */
export function extractSnippet(
  source: string,
  line: number,
  column: number,
  policy: RedactionPolicy = DEFAULT_REDACTION,
  radius = SNIPPET_RADIUS,
): SourceSnippet | undefined {
  if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line < 1 || column < 1)
    return undefined
  let offset = 0
  for (let i = 1; i < line; i++) {
    const next = source.indexOf("\n", offset)
    if (next === -1) return undefined
    offset = next + 1
  }
  offset += column - 1
  if (offset >= source.length) return undefined
  const at = source.charAt(offset)
  // Keep a surrogate pair together: a high surrogate takes its low half.
  const width = at.charCodeAt(0) >= 0xd800 && at.charCodeAt(0) <= 0xdbff ? 2 : 1
  // Redaction sees the text around the position as one piece, so a secret cannot slip through split in two.
  const from = windowStart(source, Math.max(0, offset - radius - REDACTION_MARGIN))
  if (from === undefined) {
    const hidden = policy.replacement
    return Object.freeze({ before: hidden, at: hidden, after: hidden })
  }
  const around = source.slice(from, offset + width + radius + REDACTION_MARGIN)
  const spans = findSecrets(around, policy, () => undefined)
  const part = (start: number, end: number): string =>
    applySpans(around, spans, policy.replacement, start - from, Math.min(end - from, around.length))
  return Object.freeze({
    before: part(Math.max(0, offset - radius), offset),
    at: part(offset, offset + width),
    after: part(offset + width, offset + width + radius),
  })
}

/**
 * Joins a snippet into one string for a log line, with the triggering character between `⟦` and `⟧`.
 *
 * @param snippet - A snippet from `extractSnippet` or `diagnostics.snippet`.
 * @returns `before`, then the marked `at`, then `after`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { renderSnippet } from "@maverickcer/error-cap"
 *
 * renderSnippet({ before: "throw new ", at: "E", after: "rror(x)" })
 * // "throw new ⟦E⟧rror(x)"
 * ```
 */
export function renderSnippet(snippet: SourceSnippet): string {
  return `${snippet.before}⟦${snippet.at}⟧${snippet.after}`
}

/**
 * Adds the source snippet for the error's origin. Read the file yourself and pass its text; this function reads no files.
 *
 * @param error - The normalized error. It needs `diagnostics.origin`.
 * @param source - The text of `origin.file`.
 * @param policy - Redaction applied to the snippet text.
 * @returns A frozen copy with `diagnostics.snippet` set. The same `error` when it has no origin or the origin lies outside `source`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, withSnippet } from "@maverickcer/error-cap"
 *
 * const error = normalizeError(new Error("boom"))
 * const withSource = withSnippet(error, "throw new Error('boom')")
 * console.log(withSource.diagnostics?.snippet)
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export function withSnippet(
  error: NormalizedError,
  source: string,
  policy: RedactionPolicy = DEFAULT_REDACTION,
): NormalizedError {
  const origin = ownView(ownView(error).diagnostics)?.origin
  if (origin === undefined) return error
  const snippet = extractSnippet(source, origin.line, origin.column, policy)
  return snippet === undefined
    ? error
    : keepMark(error, { ...error, diagnostics: Object.freeze({ ...error.diagnostics, snippet }) })
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5
  // UTF-16 code units, not code points.
  for (const unit of text.split("")) {
    h ^= unit.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

/**
 * Builds a stable key for grouping the same problem in logs and dashboards. The message is never used, since it varies.
 * The key is the code and version. It adds the source around the origin when known, which survives line shifts. Without
 * a snippet it adds the file name and function. For `CORE.UNKNOWN` it adds the error name (or thrown class) and original code, so unknown errors do not collapse into one.
 *
 * @param error - The normalized error.
 * @returns The parts joined with `|`, such as `CORE.UNKNOWN@1|TypeError`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fingerprintOf, normalizeError } from "@maverickcer/error-cap"
 *
 * const key = fingerprintOf(normalizeError(new Error("boom")))
 * ```
 */
export function fingerprintOf(error: NormalizedError): string {
  const d = ownView(ownView(error).diagnostics)
  const parts = [`${error.identity.code}@${error.identity.version}`]
  if (error.identity.code === "CORE.UNKNOWN") {
    const name = d?.metadata?.["errorName"]
    // Outside "full" there is no `errorName`; a class name is then in `thrownType`.
    const type = d?.thrownType
    if (typeof name === "string") parts.push(name)
    // A missing type reads as the word "undefined", which is no class name.
    else if (type !== "Error" && /^[A-Z]/.test(String(type))) parts.push(String(type))
    if (d?.originalCode !== undefined) parts.push(d.originalCode)
  }
  if (d?.snippet !== undefined) parts.push(fnv1a(renderSnippet(d.snippet)))
  else if (d?.origin !== undefined)
    parts.push(
      `${String(d.origin.file.split(/[\\/]/).pop())}${ownRead(d.origin, "function") !== undefined ? `:${d.origin.function}` : ""}`,
    )
  return parts.join("|")
}
