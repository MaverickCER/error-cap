import { ownView, ownRead } from "../built/index.js"
import { isMessageId } from "../definitions/index.js"
import { isProblemCode } from "../public-data/index.js"
import { createNormalizer, type NormalizeOptions } from "../normalize/index.js"
import type { MessageCatalog } from "../messages/index.js"
import type { ErrorParser, ParserContext, ParserResult } from "../parsers/index.js"
import {
  issueParser,
  issuesResult,
  objectKey,
  readIssueItems,
  readPath,
} from "../issue-list/index.js"
import type { JsonValue, NormalizedError, PublicFieldProblem } from "../types/index.js"
import { VALIDATION_INVALID_INPUT } from "../standard-schema/index.js"

/**
 * Default English text for each problem code, keyed by message id `validation.<code>`. The codes include the Valibot
 * issue types. Spread it into your message map and add translations next to it.
 * The wording follows GOV.UK advice: say what to enter, no "please", no "invalid".
 */
const EN: Readonly<Record<string, string>> = {
  string: "Enter text.",
  number: "Enter a number.",
  integer: "Enter a whole number.",
  boolean: "Select yes or no.",
  date: "Enter a real date.",
  array: "Enter a list of values.",
  object: "Enter a value.",
  literal: "Enter one of the allowed values.",
  picklist: "Select one of the options.",
  email: "Enter an email address in the correct format, like name@example.com.",
  url: "Enter a web address in the correct format.",
  uuid: "Enter an identifier in the correct format.",
  non_empty: "Enter a value. This field cannot be empty.",
  min_length: "This is too short.",
  max_length: "This is too long.",
  length: "This is not the right length.",
  min_value: "Enter a larger value.",
  max_value: "Enter a smaller value.",
  gt_value: "Enter a larger value.",
  lt_value: "Enter a smaller value.",
  value: "Enter the expected value.",
  regex: "Enter a value in the correct format.",
  starts_with: "This does not start as expected.",
  ends_with: "This does not end as expected.",
  includes: "A required part is missing.",
  check: "Check this value and try again.",
  required: "Enter a value.",
  taken: "This is already in use.",
  mismatch: "The values do not match.",
  invalid: "Check this value and try again.",
}

/**
 * The default English text for Valibot issues as a message catalog, one `validation.<type>` entry per issue type.
 * Spread it into your message map and add translations next to it.
 */
export const valibotMessages: MessageCatalog = Object.freeze(
  Object.fromEntries(
    Object.entries(EN).map(([type, text]) => [`validation.${type}`, Object.freeze({ en: text })]),
  ),
)

const KINDS: ReadonlySet<unknown> = new Set(["schema", "validation", "transformation"])
const isKind = (value: unknown): value is string => KINDS.has(value)
const TYPE = /^[a-z][a-z0-9_]{0,63}$/

/** Options for {@link createValibotParser}. */
export interface ValibotParserOptions {
  /**
   * The parser id, shown in diagnostics and used to find the parser in a registry.
   * @defaultValue "valibot"
   */
  readonly id?: string
  /**
   * The parser order. Parsers with a higher number run first.
   * @defaultValue 60
   */
  readonly priority?: number
}

interface Issue {
  readonly path: (string | number)[]
  readonly type: string
  readonly kind: string
  readonly message: string
  readonly received?: string
}

function segmentKey(item: unknown, ctx: ParserContext): string | number | undefined {
  if (typeof item === "string" || typeof item === "number") return item
  if (typeof item === "object" && item) return objectKey(item, ctx)
  return undefined
}

/** One issue in Valibot's shape, or undefined when `kind`, `type` or `message` is missing or malformed. */
function readIssue(item: unknown, ctx: ParserContext): Issue | undefined {
  if (typeof item !== "object" || !item) return undefined
  const p = ctx.inspect(item)
  const kind = p.get("kind")
  const type = p.get("type")
  const message = p.get("message")
  if (!isKind(kind)) return undefined
  if (typeof type !== "string" || !TYPE.test(type) || typeof message !== "string") return undefined
  const received = p.get("received")
  return {
    path: readPath(p.get("path"), ctx, segmentKey),
    type,
    kind,
    message,
    ...(typeof received === "string" ? { received } : {}),
  }
}

function readIssues(
  input: unknown,
  ctx: ParserContext,
): { issues: Issue[]; total: number } | undefined {
  const read = readIssueItems(input, ctx)
  if (read === undefined) return undefined
  const issues: Issue[] = []
  for (const item of read.items) {
    const issue = readIssue(item, ctx) // every issue must have Valibot's shape
    if (issue === undefined) return undefined
    issues.push(issue)
  }
  return issues.length === 0 ? undefined : { issues, total: read.total }
}

/**
 * Recognizes Valibot issues (`kind`, `type`, `message`, optional `path`) without importing Valibot.
 * Each field gets its issue type as the problem code, so a client can show the text of `validation.<type>` in the
 * reader's language. Valibot's message and `received` texts, which can echo what the person typed, are kept only with
 * `diagnostics: "full"`.
 *
 * @param options - The parser id and priority.
 * @returns A parser for the `VALIDATION.INVALID_INPUT` identity, to pass to `createNormalizer` in `parsers`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Every issue in the list must have Valibot's shape, or the parser does not match.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createValibotParser } from "@maverickcer/error-cap/valibot"
 *
 * const normalizer = createNormalizer({ parsers: [createValibotParser()] })
 * const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
 * console.log(normalizer.normalize({ issues }).identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export function createValibotParser(
  options: ValibotParserOptions = {},
): ErrorParser<typeof VALIDATION_INVALID_INPUT> {
  options = ownView(options)
  return issueParser(
    VALIDATION_INVALID_INPUT,
    options.id ?? "valibot",
    options.priority ?? 60,
    readIssues,
    (found): ParserResult => {
      const fields = found.issues.map((i): PublicFieldProblem => ({
        path: i.path,
        code: isProblemCode(i.type) ? i.type : "invalid",
      }))
      const thrownIssues: JsonValue[] = found.issues.map((i): JsonValue => ({
        path: i.path,
        type: i.type,
        kind: i.kind,
        message: i.message,
        ...(ownRead(i, "received") !== undefined ? { received: i.received } : {}),
      }))
      return issuesResult(
        VALIDATION_INVALID_INPUT,
        { kept: found.issues.length, total: found.total },
        fields,
        {
          source: "valibot",
          provider: "valibot",
          metadata: { issues: found.issues.map((i) => ({ path: i.path, type: i.type })) },
          thrownMetadata: { issues: thrownIssues },
        },
      )
    },
  )
}

/**
 * Normalizes Valibot issues, for example `result.issues` from `safeParse`.
 *
 * @param issues - The Valibot issue list.
 * @param options - Normalizer options. When `parsers` is not set, the Valibot parser is used.
 * @returns The normalized error with the issues as public fields.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeValibotIssues } from "@maverickcer/error-cap/valibot"
 *
 * const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
 * const error = normalizeValibotIssues(issues)
 * console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export function normalizeValibotIssues(
  issues: readonly unknown[],
  options: NormalizeOptions = {},
): NormalizedError {
  options = ownView(options)
  const parsers = options.parsers === undefined ? [createValibotParser()] : options.parsers
  return createNormalizer({ ...options, parsers }).normalize({ issues })
}

export { isMessageId }
