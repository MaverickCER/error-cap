import { ownView } from "../built/index.js"
import { defineError, ERROR_DOCS_BASE } from "../definitions/index.js"
import { createNormalizer, type NormalizeOptions } from "../normalize/index.js"
import type { ErrorParser, ParserContext, ParserResult } from "../parsers/index.js"
import {
  issueParser,
  issuesResult,
  objectKey,
  readIssueItems,
  readPath,
} from "../issue-list/index.js"
import type { NormalizedError, ProblemCode, PublicFieldProblem } from "../types/index.js"

/** The one validation definition that the Standard Schema and Valibot parsers return. Per-field problems are public fields. */
export const VALIDATION_INVALID_INPUT = defineError({
  namespace: "VALIDATION",
  code: "INVALID_INPUT",
  category: "validation",
  publicMessage: "Some of the information provided is not valid.",
  troubleshooting: {
    text: "Check the fields marked with a problem, correct them, and send the form again.",
    action: "fix-input",
  },
  surfaces: ["returned"],
  httpStatus: 400,
  docs: `${ERROR_DOCS_BASE}/VALIDATION.INVALID_INPUT`,
  developerFix:
    "Show each entry of public.fields next to its field; nothing in the server needs to change.",
  groups: ["validation"],
  retry: { retryable: false },
  owner: "@maverickcer/error-cap/standard-schema",
})

function segment(value: unknown, ctx: ParserContext): string | number | undefined {
  if (typeof value === "string" || typeof value === "number") return value
  if (typeof value === "symbol") return value.toString()
  if (typeof value === "object" && value) return objectKey(value, ctx)
  return undefined
}

function readIssues(
  input: unknown,
  ctx: ParserContext,
): { issues: { message: string; path: (string | number)[] }[]; total: number } | undefined {
  const read = readIssueItems(input, ctx)
  if (read === undefined) return undefined
  const issues: { message: string; path: (string | number)[] }[] = []
  for (const item of read.items) {
    if (typeof item !== "object" || !item) continue
    const props = ctx.inspect(item)
    const message = props.get("message")
    if (typeof message !== "string") continue
    issues.push({ message, path: readPath(props.get("path"), ctx, segment) })
  }
  return issues.length === 0 ? undefined : { issues, total: read.total }
}

/** Options for {@link createStandardSchemaParser}. */
export interface StandardSchemaParserOptions {
  /**
   * The parser id, shown in diagnostics and used to find the parser in a registry.
   * @defaultValue "standard-schema"
   */
  readonly id?: string
  /**
   * The parser order. Parsers with a higher number run first.
   * @defaultValue 50
   */
  readonly priority?: number
  /**
   * Says what is wrong with a field, so the client can show a translated message by it. Receives the path and the
   * validator's message; return undefined for "invalid". The validator's text is never sent.
   * @defaultValue undefined, so each field's code is "invalid".
   */
  readonly problemCode?: (issue: {
    readonly path: readonly (string | number)[]
    readonly message: string
  }) => ProblemCode | undefined
}

/**
 * Creates a parser for a Standard Schema V1 failure result (`{ issues }`). It never imports or calls a validator.
 * Use it for any validator that follows the Standard Schema spec. The validator's message text stays in diagnostics.
 *
 * @param options - The parser id, the priority and an optional function that gives each issue a problem code.
 * @returns A parser for the `VALIDATION.INVALID_INPUT` identity, to pass to `createNormalizer` in `parsers`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Issues without a string `message` are skipped. A throwing `problemCode` is treated as returning undefined.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createStandardSchemaParser } from "@maverickcer/error-cap/standard-schema"
 *
 * const normalizer = createNormalizer({ parsers: [createStandardSchemaParser()] })
 * const error = normalizer.normalize({ issues: [{ message: "Required", path: ["email"] }] })
 * console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export function createStandardSchemaParser(
  options: StandardSchemaParserOptions = {},
): ErrorParser<typeof VALIDATION_INVALID_INPUT> {
  const given = options
  options = ownView(options)
  return issueParser(
    VALIDATION_INVALID_INPUT,
    options.id ?? "standard-schema",
    options.priority ?? 50,
    readIssues,
    (found): ParserResult => {
      const fields = found.issues.map((i): PublicFieldProblem => {
        let code: ProblemCode | undefined
        try {
          const own = options.problemCode
          code = own && (Reflect.apply(own, given, [i]) as ProblemCode | undefined)
        } catch {
          // A callback that throws gives no code.
        }
        return { path: i.path, code: code ?? "invalid" }
      })
      return issuesResult(
        VALIDATION_INVALID_INPUT,
        { kept: found.issues.length, total: found.total },
        fields,
        {
          source: "standard-schema",
          metadata: { issues: fields },
          thrownMetadata: {
            issues: found.issues.map((i) => ({ path: i.path, message: i.message })),
          },
        },
      )
    },
  )
}

/**
 * Normalizes a list of Standard Schema issues, for example `result.issues`.
 *
 * @param issues - The issue list. Each issue needs a string `message` and may have a `path`.
 * @param options - Normalizer options. When `parsers` is not set, the Standard Schema parser is used.
 * @returns The normalized error with the issues as public fields.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeValidationIssues } from "@maverickcer/error-cap/standard-schema"
 *
 * const error = normalizeValidationIssues([{ message: "Required", path: ["email"] }])
 * console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export function normalizeValidationIssues(
  issues: readonly unknown[],
  options: NormalizeOptions = {},
): NormalizedError {
  options = ownView(options)
  const parsers = options.parsers === undefined ? [createStandardSchemaParser()] : options.parsers
  return createNormalizer({ ...options, parsers }).normalize({ issues })
}
