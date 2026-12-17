/**
 * Build and CI helpers for error-cap, as pure functions: the error-page planner and the pieces the `error-cap report`
 * command is made of. Nothing here reads a file, the environment or the clock, so it runs in any JavaScript runtime
 * including a browser; the command and your own scripts decide where the planned files are read and written.
 */
import { ownView } from "../built/index.js"
import type { ErrorReportPlanInput, PlannedFile } from "../report-plan/index.js"

export { planErrorReport } from "../report-plan/index.js"
export type { ErrorReportPlanInput, PlannedFile }

/** The words the tooling functions say to a person. Replace any of them to translate or reword. */
export interface ToolingMessages {
  /**
   * Said when the report command is missing a flag or has both modes.
   * @defaultValue "error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write."
   */
  readonly reportNeedsFlags: string
}

/** The English words, used when a message is not replaced. */
export const defaultToolingMessages: ToolingMessages = Object.freeze({
  reportNeedsFlags:
    "error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write.",
})

/** The flags of `error-cap report`, read from a command line. */
export type ReportArguments =
  | {
      /** True when the flags are usable. */
      readonly ok: true
      /** The definitions module to import. */
      readonly definitions: string
      /** The folder the pages are written to or checked in. */
      readonly out: string
      /** Write the files, or only check them. */
      readonly mode: "check" | "write"
      /** The package name, `package` when not given. */
      readonly name: string
      /** The address the pages are published to, when given. */
      readonly baseUrl?: string
    }
  | {
      /** False when a flag is missing or both modes are given. */
      readonly ok: false
      /** Why the words could not be used. */
      readonly message: string
    }

function flagValue(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name)
  const value = at === -1 ? undefined : args[at + 1]
  return value === undefined || value.startsWith("--") ? undefined : value
}

/**
 * Reads the words of `error-cap report`.
 *
 * @param args - The command line words, starting with `report`.
 * @param messages - Replacements for the words said to a person.
 * @returns The options, or `{ ok: false, message }` when a flag is missing or both `--check` and `--write` are given.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { parseReportArguments } from "@maverickcer/error-cap/tooling"
 *
 * const parsed = parseReportArguments(["report", "--definitions", "d.mjs", "--out", "pages", "--check"])
 * ```
 */
export function parseReportArguments(
  args: readonly string[],
  messages: Partial<ToolingMessages> = {},
): ReportArguments {
  messages = ownView(messages)
  const definitions = flagValue(args, "--definitions")
  const out = flagValue(args, "--out")
  const check = args.includes("--check")
  const write = args.includes("--write")
  if (definitions === undefined || out === undefined || check === write)
    return {
      ok: false,
      message: messages.reportNeedsFlags ?? defaultToolingMessages.reportNeedsFlags,
    }
  const baseUrl = flagValue(args, "--base-url")
  return {
    ok: true,
    definitions,
    out,
    mode: write ? "write" : "check",
    name: flagValue(args, "--name") ?? "package",
    ...(baseUrl !== undefined ? { baseUrl } : {}),
  }
}

/**
 * The planned files that differ from what is there now.
 *
 * @param plan - The planned files.
 * @param read - Returns the current text of a planned path, or undefined when the file is not there. A throw counts as
 *   missing.
 * @returns The paths that are missing or different, in plan order. Empty means nothing drifted.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const drifted = compareReportPlan(plan, (path) => files.get(path))
 * ```
 */
export function compareReportPlan(
  plan: { readonly files: readonly PlannedFile[] },
  read: (path: string) => string | undefined,
): readonly string[] {
  const drifted: string[] = []
  for (const file of plan.files) {
    let current: string | undefined
    try {
      current = read(file.path)
    } catch {
      // A file that cannot be read counts as missing.
    }
    if (current !== file.text) drifted.push(file.path)
  }
  return drifted
}

/** True for a path that stays inside the folder it is joined to: relative, with plain `/` segments. */
function isContained(path: string): boolean {
  // An empty or absolute path has an empty segment, which the last line refuses.
  if (path.includes("\0") || path.includes("\\")) return false
  if (/^[A-Za-z]:/.test(path)) return false
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
}

/**
 * The planned paths that would leave the output folder when joined to it. Check before any write.
 *
 * @param plan - The planned files.
 * @returns Every path that is empty, absolute, drive-lettered, backslashed, NUL-bearing or has an empty, `.` or `..`
 *   segment. Empty means every path is safe.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * if (unsafeReportPaths(plan).length > 0) throw new Error("unsafe plan")
 * ```
 */
export function unsafeReportPaths(plan: {
  readonly files: readonly PlannedFile[]
}): readonly string[] {
  return plan.files.filter((file) => !isContained(file.path)).map((file) => file.path)
}
