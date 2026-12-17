import { ownView } from "../built/index.js"
import type { DefinitionSource } from "../definitions/index.js"
import { problemDetailsSchema } from "../http/index.js"
import {
  createErrorReport,
  markdownText,
  renderErrorReportMarkdown,
  type ErrorReport,
  type ErrorReportEntry,
  parameterList,
} from "../report/index.js"

/** One generated document: a path relative to the output folder and its text. */
export interface PlannedFile {
  /** The path, with `/` as the separator. */
  readonly path: string
  /** The file text, ending in a newline. */
  readonly text: string
}

/** Input for {@link planErrorReport}. */
export interface ErrorReportPlanInput {
  /** The package name. */
  readonly package: string
  /**
   * The package version.
   * @defaultValue undefined, so the documents name no version.
   */
  readonly version?: string
  /** The definitions or catalogs to document. The `CORE` definitions are always included. */
  readonly sources: readonly DefinitionSource[]
  /**
   * The address of the folder the generated pages are published to. A page links its siblings by it.
   * @defaultValue undefined, so pages link by relative file name.
   */
  readonly baseUrl?: string
}

const md = markdownText

function entryPage(e: ErrorReportEntry, link: (code: string) => string): string {
  e = ownView(e)
  const deprecated = ownView(e.deprecated)
  const lines = [`# ${md(e.title ?? e.code)}`, "", `Code: \`${e.code}\``, ""]
  if (e.summary !== undefined) lines.push(md(e.summary), "")
  lines.push(
    "| Field | Value |",
    "|---|---|",
    `| Category | ${md(e.category)} |`,
    `| Level | ${e.level} |`,
    `| Message | ${md(e.message)} |`,
    `| Message id | ${md(e.messageId)} |`,
    `| Retry | ${String(e.retry.retryable)} |`,
  )
  if (e.httpStatus !== undefined) lines.push(`| HTTP status | ${e.httpStatus} |`)
  if (e.since !== undefined) lines.push(`| Since | ${md(e.since)} |`)
  if (Object.keys(e.parameters).length > 0)
    lines.push(`| Parameters | ${md(parameterList(e.parameters))} |`)
  lines.push("")
  if (e.troubleshooting !== null)
    lines.push(
      "## What the reader can do",
      "",
      `${md(e.troubleshooting.text)} (${e.troubleshooting.action})`,
      "",
    )
  if (e.developerFix !== undefined)
    lines.push("## What the developer does", "", md(e.developerFix), "")
  if (deprecated !== undefined)
    lines.push(
      "## Deprecated",
      "",
      `Since ${md(deprecated.since)}${
        deprecated.replacedBy !== undefined
          ? `; use [${md(deprecated.replacedBy)}](${link(deprecated.replacedBy)})`
          : ""
      }${deprecated.retired === true ? ". It is no longer emitted." : "."}`,
      "",
    )
  if (e.context !== undefined) lines.push("## Note for translators", "", md(e.context), "")
  return `${lines.join("\n").trimEnd()}\n`
}

/**
 * Plans every generated document of a package's errors, as data: an index, one page per code, the report as JSON and the problem schema.
 * It is pure and writes nothing, so a build step or `error-cap report` decides where the files go. The same input
 * gives the same bytes.
 *
 * @param input - The package name, version, definition sources and an optional base address.
 * @returns The files, sorted by path.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.
 * @example
 * ```ts
 * import { planErrorReport } from "@maverickcer/error-cap"
 *
 * const { files } = planErrorReport({ package: "orders", sources: [] })
 * files.map((f) => f.path)
 * ```
 */
export function planErrorReport(input: ErrorReportPlanInput): {
  /** The files to write, sorted by path. */
  readonly files: readonly PlannedFile[]
} {
  input = ownView(input)
  // The plan always documents the CORE errors.
  const report: ErrorReport = createErrorReport({ ...input, omitCore: false })
  const base = input.baseUrl?.replace(/\/+$/, "")
  const link = (code: string): string => (base !== undefined ? `${base}/${code}` : `${code}.md`)
  const texts = new Map<string, string>([
    ["ERRORS.md", renderErrorReportMarkdown(report)],
    ["errors.json", `${JSON.stringify(report, null, 2)}\n`],
    ["problem-details.schema.json", `${JSON.stringify(problemDetailsSchema, null, 2)}\n`],
  ])
  const pages = new Map<string, string[]>()
  for (const e of report.errors)
    pages.set(e.code, [...(pages.get(e.code) ?? []), entryPage(e, link)])
  for (const [code, parts] of pages) texts.set(`errors/${code}.md`, parts.join("\n"))
  // The default sort compares code units, so the order is the same on every machine.
  const files = [...texts.keys()]
    .sort()
    .map((path): PlannedFile => Object.freeze({ path, text: texts.get(path) as string }))
  return Object.freeze({ files: Object.freeze(files) })
}
