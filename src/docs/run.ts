/** The `error-cap docs` command, kept apart from the entry file so tests can call it. */
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { DefinitionSource } from "../definitions/index.js"
import { createNormalizer } from "../normalize/index.js"
import { planErrorReport } from "../report-plan/index.js"
import { compareReportPlan, parseReportArguments, unsafeReportPaths } from "../tooling/index.js"
import { syncDocs } from "./index.js"

const USAGE = [
  "Usage: error-cap docs --project <tsconfig.json> --definitions <module.mjs> (--check | --write) [--prune]",
  "       error-cap report --definitions <module.mjs> --out <dir> (--check | --write) [--name <package>] [--base-url <url>]",
].join("\n")

interface Definitions {
  readonly definitions?: readonly DefinitionSource[]
  readonly default?: readonly DefinitionSource[]
}

function readFlag(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}

/** Prints the result of a sync and returns the process exit code. */
function report(result: ReturnType<typeof syncDocs>, check: boolean): number {
  // File names use `/` on every system; the working directory does not.
  const rel = (f: string): string => f.replace(`${process.cwd().replaceAll("\\", "/")}/`, "")
  console.log(`${result.functions} functions in ${result.files} files.`)
  for (const u of result.unregistered)
    console.log(`unregistered: ${u.code} (${rel(u.file)} ${u.name})`)
  for (const s of result.stale) console.log(`stale: ${s.code} (${rel(s.file)} ${s.name})`)
  const verb = result.written.length > 0 ? "updated" : "drift"
  for (const d of result.drift)
    console.log(`${verb}: ${rel(d.file)} ${d.name} +${d.added.length} ~${d.annotated.length}`)
  for (const u of result.undocumented) console.log(`undocumented: ${rel(u.file)} ${u.name}`)
  return check && !result.ok ? 1 : 0
}

/** Imports the definitions module. Prints why and returns undefined when it cannot be used. */
async function loadDefinitions(path: string): Promise<readonly DefinitionSource[] | undefined> {
  try {
    const mod = (await import(pathToFileURL(resolve(path)).href)) as Definitions
    const definitions = mod.definitions ?? mod.default
    if (!Array.isArray(definitions))
      throw new TypeError(
        "It must export `definitions` (or a default export): an array of definitions or catalogs.",
      )
    const sources = definitions as readonly DefinitionSource[]
    createNormalizer({ definitions: sources })
    return sources
  } catch (failed) {
    console.error(`Cannot use the definitions module ${path}. ${String(failed)}`)
    return undefined
  }
}

/** The first path below `root` that is a symbolic link, or undefined when there is none. Missing parts are fine. */
function firstLink(root: string, path: string): string | undefined {
  let current = root
  for (const part of path.split("/")) {
    current = join(current, part)
    try {
      if (lstatSync(current).isSymbolicLink()) return current
    } catch {
      // A part that is not there has nothing below it, so no later part can be a link.
    }
  }
  return undefined
}

/** Writes or checks the generated error pages. */
async function runReport(args: readonly string[]): Promise<number> {
  const parsed = parseReportArguments(args)
  if (!parsed.ok) {
    console.error(parsed.message)
    return 2
  }
  const definitions = await loadDefinitions(parsed.definitions)
  if (definitions === undefined) return 2
  let plan
  try {
    plan = planErrorReport({
      package: parsed.name,
      sources: definitions,
      ...(parsed.baseUrl !== undefined ? { baseUrl: parsed.baseUrl } : {}),
    })
  } catch (failed) {
    console.error(`Cannot plan the report. ${String(failed)}`)
    return 2
  }
  const root = resolve(parsed.out)
  const unsafe = unsafeReportPaths(plan)
  if (unsafe.length > 0) {
    console.error(`Refusing to use a path outside the output folder: ${unsafe[0]}`)
    return 2
  }
  if (parsed.mode === "write") {
    for (const file of plan.files) {
      const link = firstLink(root, file.path)
      if (link !== undefined) {
        console.error(`Refusing to write through a symbolic link: ${link}`)
        return 2
      }
    }
    for (const file of plan.files) {
      const target = resolve(root, file.path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, file.text)
    }
    console.log(`${plan.files.length} files written.`)
    return 0
  }
  const drifted = compareReportPlan(plan, (path) => readFileSync(resolve(root, path), "utf8"))
  for (const path of drifted) console.log(`drift: ${path}`)
  console.log(`${plan.files.length} files checked.`)
  return drifted.length > 0 ? 1 : 0
}

/**
 * Runs the `error-cap docs` command and returns the process exit code. Tests call it directly.
 *
 * @param args - The command line words, starting with `docs`, then `--definitions <module>`, `--check` or `--write`, and optional `--project` and `--prune`.
 * @returns 0 on success, 1 when `--check` finds a problem, and 2 for a usage error or a bad definitions module.
 * @remarks Runtimes: Node.js only.
 * @example
 * ```ts
 * import { runCli } from "./run.js"
 *
 * const code = await runCli(["docs", "--definitions", "./definitions.mjs", "--check"])
 * process.exitCode = code
 * ```
 */
export async function runCli(args: readonly string[]): Promise<number> {
  const check = args.includes("--check")
  const write = args.includes("--write")
  if (args[0] === "report" && !args.includes("--help")) return runReport(args)
  if (args[0] !== "docs" || args.includes("--help")) {
    console.log(USAGE)
    return args.includes("--help") ? 0 : 2
  }
  const definitionsPath = readFlag(args, "--definitions")
  if (definitionsPath === undefined || (!check && !write)) {
    console.error("error-cap docs needs --definitions <module> and one of --check or --write.")
    return 2
  }
  const definitions = await loadDefinitions(definitionsPath)
  if (definitions === undefined) return 2
  const result = syncDocs({
    project: readFlag(args, "--project") ?? "tsconfig.json",
    definitions,
    mode: write ? "write" : "check",
    prune: args.includes("--prune"),
  })
  return report(result, check)
}
