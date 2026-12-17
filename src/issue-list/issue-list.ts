import type { ErrorDefinition } from "../definitions/index.js"
import type { ErrorParser, ParserContext, ParserResult } from "../parsers/index.js"
import type { PublicFieldProblem } from "../types/index.js"
import type { VALIDATION_INVALID_INPUT } from "../standard-schema/index.js"

/** Path segments read per issue; deeper paths are cut so a hostile issue cannot grow the output. */
const MAX_PATH_SEGMENTS = 20

/**
 * Reads the capped `issues` array of an input without throwing; undefined when there is nothing to report.
 *
 * @param input - The value a parser received.
 * @param ctx - The parser context, which supplies safe reads and the issue cap.
 * @returns The first `maxValidationIssues` items and the full count, or undefined for an empty or missing list.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import type { ParserContext } from "../parsers/index.js"
 * import { readIssueItems } from "../issue-list/index.js"
 *
 * const match = (input: unknown, ctx: ParserContext): boolean => readIssueItems(input, ctx) !== undefined
 * ```
 */
export function readIssueItems(
  input: unknown,
  ctx: ParserContext,
): { items: readonly unknown[]; total: number } | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const list = ctx.inspect(input).get("issues")
  const total = ctx.arrayLength(list)
  if (total === undefined || total === 0) return undefined
  const items = ctx.readArray(list, ctx.limits.maxValidationIssues)
  return items === undefined ? undefined : { items, total }
}

/**
 * Reads the `key` of a Standard Schema path item object, as a string or number. A symbol key becomes its text.
 *
 * @param item - A path item object such as `{ key: "email" }`.
 * @param ctx - The parser context, which supplies safe property reads.
 * @returns The key, or undefined when the item has no string, number or symbol key.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import type { ParserContext } from "../parsers/index.js"
 * import { objectKey } from "../issue-list/index.js"
 *
 * const keyOf = (item: object, ctx: ParserContext) => objectKey(item, ctx) // "email" for { key: "email" }
 * ```
 */
export function objectKey(item: object, ctx: ParserContext): string | number | undefined {
  const key = ctx.inspect(item).get("key")
  if (typeof key === "string" || typeof key === "number") return key
  if (typeof key === "symbol") return key.toString()
  return undefined
}

/**
 * Converts a raw path into segments with the adapter's own rule for one segment; unusable segments are dropped.
 * At most 20 segments are read.
 *
 * @param raw - The raw `path` value of an issue.
 * @param ctx - The parser context, which supplies safe array reads.
 * @param toSegment - Turns one raw item into a string or number, or undefined to drop it.
 * @returns The usable segments in order. An unreadable path gives an empty array.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import type { ParserContext } from "../parsers/index.js"
 * import { readPath } from "../issue-list/index.js"
 *
 * const pathOf = (raw: unknown, ctx: ParserContext) =>
 *   readPath(raw, ctx, (item) => (typeof item === "string" ? item : undefined))
 * ```
 */
export function readPath(
  raw: unknown,
  ctx: ParserContext,
  toSegment: (item: unknown, ctx: ParserContext) => string | number | undefined,
): (string | number)[] {
  const path: (string | number)[] = []
  for (const seg of ctx.readArray(raw, MAX_PATH_SEGMENTS) ?? []) {
    const key = toSegment(seg, ctx)
    if (key !== undefined) path.push(key)
  }
  return path
}

/**
 * Builds the parser result shared by both adapters, noting how many issues the cap left out.
 *
 * @param definition - The validation definition to return.
 * @param counts - How many issues were kept and how many the input held.
 * @param fields - The failing fields.
 * @param diagnostics - The server-side diagnostics for the result.
 * @returns A parser result with `fields` and, when issues were cut, a `validation-issues` truncation record.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { issuesResult } from "../issue-list/index.js"
 * import { VALIDATION_INVALID_INPUT } from "../standard-schema/index.js"
 *
 * const result = issuesResult(
 *   VALIDATION_INVALID_INPUT,
 *   { kept: 1, total: 3 },
 *   [{ path: ["email"], code: "required" }],
 *   { source: "my-validator" },
 * )
 * console.log(result.truncations) // [{ kind: "validation-issues", omitted: 2 }]
 * ```
 */
export function issuesResult(
  definition: typeof VALIDATION_INVALID_INPUT,
  counts: { readonly kept: number; readonly total: number },
  fields: readonly PublicFieldProblem[],
  diagnostics: NonNullable<ParserResult["diagnostics"]>,
): ParserResult {
  const omitted = counts.total - counts.kept
  return {
    definition,
    fields,
    diagnostics,
    ...(omitted > 0 ? { truncations: [{ kind: "validation-issues" as const, omitted }] } : {}),
  }
}

/**
 * Builds a parser from a reader and a result builder: it matches when `read` finds issues and parses with the same read.
 *
 * @param definition - The one definition the parser produces.
 * @param id - The parser id.
 * @param priority - The parser priority.
 * @param read - Reads the issues of an input, or returns undefined when the input has none.
 * @param build - Turns what `read` found into the parser result.
 * @returns The parser.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { issueParser } from "../issue-list/index.js"
 * import { VALIDATION_INVALID_INPUT } from "../standard-schema/index.js"
 *
 * const parser = issueParser(VALIDATION_INVALID_INPUT, "mine", 10, () => undefined, () => undefined)
 * ```
 */
export function issueParser<D extends ErrorDefinition, F>(
  definition: D,
  id: string,
  priority: number,
  read: (input: unknown, ctx: ParserContext) => F | undefined,
  build: (found: F) => ParserResult,
): ErrorParser<D> {
  return {
    contract: 1,
    produces: [definition],
    id,
    priority,
    match: (input, ctx) => read(input, ctx) !== undefined,
    parse: (input, ctx): ParserResult | undefined => {
      const found = read(input, ctx)
      return found === undefined ? undefined : build(found)
    },
  }
}
