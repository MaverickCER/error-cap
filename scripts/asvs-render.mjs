#!/usr/bin/env node
/**
 * Renders the OWASP ASVS map. Reads the map (`specs/asvs.json`), writes `specs/asvs.md` beside it and the counts block
 * in the README between `<!-- ASVS:START -->` and `<!-- ASVS:END -->`. Dependency-free ESM: another package copies
 * this file and `asvs-guard.mjs` into its own `scripts/` folder, or calls them from dev tooling, with no runtime
 * dependency.
 *
 *   node scripts/asvs-render.mjs                 write both files
 *   node scripts/asvs-render.mjs --check         say whether both files match the map; exit 1 when they do not
 *   node scripts/asvs-render.mjs --root <dir>    the repository root (default: the folder above scripts/)
 *   node scripts/asvs-render.mjs --map <file>    the map, relative to the root (default: specs/asvs.json)
 *
 * The README block, with the Level 1 line, is rendered only while every Level 1 row passes `level1Failures`. While
 * one fails, the script prints the failures and removes the block, so the README never states Level 1 without the
 * map behind it; the map file is written either way. A README that has no block gets one under the heading
 * `## Security and supply chain`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { STATUSES, counts, level1Failures, percentages } from "./asvs-guard.mjs"

export const START = "<!-- ASVS:START -->"
export const END = "<!-- ASVS:END -->"
export const HEADING = "## Security and supply chain"
export const LINE = "Built to OWASP ASVS 5.0 Level 1, working toward Level 3."
const STATEMENT =
  "This describes engineering practice and the mapped tests, not a certification, audit result or legal claim."

/** Text as Prettier writes it in a table cell: `*` and underscores at a word edge are escaped, `|` and line breaks too. */
function cellText(value) {
  return String(value)
    .replaceAll(/\s*\n\s*/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("*", "\\*")
    .replaceAll("|", "\\|")
    .replaceAll(/(^|[^\p{L}\p{N}_])(_+)|(_+)([^\p{L}\p{N}_]|$)/gu, (_, a, b, c, d) =>
      b === undefined ? `\\${c}${d}` : `${a}\\${b}`,
    )
}

/** A Markdown table, aligned the way Prettier aligns it. Cells are already escaped. */
function table(header, body) {
  const cells = [header, ...body]
  const widths = header.map((_, column) =>
    Math.max(3, ...cells.map((row) => [...String(row[column])].length)),
  )
  const line = (row) =>
    `| ${row.map((cell, column) => String(cell) + " ".repeat(widths[column] - [...String(cell)].length)).join(" | ")} |`
  return [
    line(cells[0]),
    `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`,
    ...cells.slice(1).map(line),
  ].join("\n")
}

/** The evidence, pointer or reason cell of a row. */
function proof(row) {
  let text
  if (row.applicability === "applies") {
    text = (row.evidence ?? [])
      .map((entry) =>
        entry.test === undefined
          ? `\`${entry.doc}\` "${cellText(entry.heading)}"`
          : `\`${entry.test}\` "${cellText(entry.title)}"`,
      )
      .join("; ")
  } else if (row.applicability === "consumer") {
    text = `\`${row.pointer}\``
  } else {
    text = cellText(row.reason)
  }
  return row.note === undefined ? text : `${text} ${cellText(row.note)}`
}

/** The gap and next step of a row, or an empty cell. */
function gapOf(row) {
  return row.gap === undefined ? "" : `${cellText(row.gap)}. Next: ${cellText(row.next)}`
}

/** The counts table: one row per level, one column per status. */
function countsTable(map) {
  const figures = counts(map)
  return table(
    ["Level", "Rows", ...STATUSES.map((status) => status[0].toUpperCase() + status.slice(1))],
    [1, 2, 3].map((level) => [
      level,
      figures[level].total,
      ...STATUSES.map((status) => figures[level].byStatus[status]),
    ]),
  )
}

/** The text of `specs/asvs.md`. */
export function renderMap(map) {
  const sections = [1, 2, 3].flatMap((level) => {
    const rows = map.rows.filter((row) => row.level === level)
    const chapters = [...new Set(rows.map((row) => row.chapter))]
    return [
      `## Level ${level}`,
      "",
      ...chapters.flatMap((chapter) => [
        `### ${chapter}`,
        "",
        table(
          [
            "Id",
            "Applicability",
            "Status",
            "Requirement",
            "Evidence, pointer or reason",
            "Gap and next",
          ],
          rows
            .filter((row) => row.chapter === chapter)
            .map((row) => [
              row.id,
              row.applicability,
              row.status,
              cellText(row.text),
              proof(row),
              gapOf(row),
            ]),
        ),
        "",
      ]),
    ]
  })
  return [
    "# OWASP ASVS 5.0 map",
    "",
    "This file is generated from `specs/asvs.json` by `node scripts/asvs-render.mjs`. Do not edit it by hand.",
    "",
    `- Standard: ${map.standard} ${map.version}`,
    `- Source: ${map.source}`,
    `- Read: ${map.read}`,
    `- Requirements: ${map.rows.length}`,
    "",
    "Applicability: `applies` means this package implements or enforces the requirement itself, and the evidence names the test or the document. `consumer` means the host application does it, and the pointer names the section that says how. `not applicable` carries the reason. A `partial` or `planned` row names its gap and the next step.",
    "",
    STATEMENT,
    "",
    "## Your application's duty",
    "",
    "Requirements this package has no part in. Your application meets each one itself.",
    "",
    ...map.rows
      .filter((row) => row.scope === "host")
      .map((row) => `- ${row.id} (Level ${row.level}): ${cellText(row.text)}`),
    "",
    "## Counts",
    "",
    countsTable(map),
    "",
    ...sections,
  ]
    .join("\n")
    .replace(/\n+$/, "\n")
}

/** The figures per level: met, assisted, open, the application's duty and not applicable. */
function percentageLines(map) {
  const figures = percentages(map)
  return table(
    [
      "Level",
      "Met",
      "Assisted",
      "Open",
      "Your application's duty",
      "Not applicable",
      "Met or assisted",
    ],
    [1, 2, 3].map((level) => {
      const f = figures[level]
      const share = `${f.covered} of ${f.applicable} (${f.coveredPercent}%)`
      return [level, f.met, f.assisted, f.open, f.host, f.none, share]
    }),
  )
}

/** The sentences under the Level 1 line. */
function scopeLines(map) {
  const url = map.mapUrl ?? "specs/asvs.md"
  return `This covers the package's own code. Your application must meet ${percentages(map)[1].host} further Level 1 requirements itself: [the list](${url}#your-applications-duty).`
}

/**
 * The README block, markers included. The Level 1 line appears only when the Level 1 gate passes; the counts and the
 * percentages always show.
 * @param map - The map.
 * @param passes - Whether the Level 1 gate passes.
 */
export function renderBlock(map, passes = true) {
  return [
    START,
    "",
    ...(passes
      ? [LINE, "", scopeLines(map)]
      : ["Level 1 is not complete: the open rows are listed in the map."]),
    "",
    `The requirements your application meets on its own are listed in [the map](${map.mapUrl ?? "specs/asvs.md"}#your-applications-duty).`,
    "",
    percentageLines(map),
    "",
    "### What stays with your application",
    "",
    "Each line is a requirement your application meets, with what error-cap offers for it.",
    "",
    ...map.rows
      .filter((row) => row.applicability === "consumer")
      .map((row) => `- ${row.id.replace("v5.0.0-", "")}: ${cellText(row.note)}`),
    "",
    `${STATEMENT} The full map, with the test or document behind each row, is [specs/asvs.md](${map.mapUrl ?? "specs/asvs.md"}).`,
    END,
  ].join("\n")
}

/** The README text with the block in place: replaced between the markers, or inserted under the heading. */
export function renderReadme(readme, block) {
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  if (start !== -1 && end > start)
    return readme.slice(0, start) + block + readme.slice(end + END.length)
  const heading = readme.indexOf(HEADING)
  if (heading === -1) throw new Error(`README.md has no "${HEADING}" heading`)
  const after = heading + HEADING.length
  return `${readme.slice(0, after)}\n\n${block}${readme.slice(after)}`
}

/** The README text without the block, and without the blank line that set it apart. */
export function stripBlock(readme) {
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  if (start === -1 || end < start) return readme
  return readme.slice(0, start).replace(/\n*$/, "") + readme.slice(end + END.length)
}

/**
 * Renders both files from the map.
 * @param options.root - The repository root.
 * @param options.map - The map file, relative to the root.
 * @param options.write - Write the files; otherwise only compare.
 * @returns `problems` (the Level 1 failures; the README block is absent while there are any) and `stale` (the files
 * that differ from what the map renders).
 */
export function renderAll({ root, map = "specs/asvs.json", write = false }) {
  const mapFile = path.join(root, map)
  const mdFile = mapFile.replace(/\.json$/, ".md")
  const readmeFile = path.join(root, "README.md")
  const data = JSON.parse(readFileSync(mapFile, "utf8"))
  const problems = level1Failures(data, root)
  const md = renderMap(data)
  const current = readFileSync(readmeFile, "utf8")
  const readme = renderReadme(current, renderBlock(data, problems.length === 0))
  const stale = []
  if (!existsSync(mdFile) || readFileSync(mdFile, "utf8") !== md)
    stale.push(path.relative(root, mdFile))
  if (current !== readme) stale.push("README.md")
  if (write) {
    writeFileSync(mdFile, md)
    writeFileSync(readmeFile, readme)
  }
  return { problems, stale }
}

function main() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => {
    const at = args.indexOf(name)
    return at === -1 ? fallback : (args[at + 1] ?? fallback)
  }
  const root = path.resolve(
    option("--root", path.join(path.dirname(fileURLToPath(import.meta.url)), "..")),
  )
  const check = args.includes("--check")
  const { problems, stale } = renderAll({
    root,
    map: option("--map", "specs/asvs.json"),
    write: !check,
  })
  if (problems.length > 0) {
    console.error(
      `The Level 1 checks fail, so the Level 1 line is not rendered:\n${problems.join("\n")}`,
    )
  }
  if (check) {
    if (stale.length > 0) {
      console.error(`Out of date: ${stale.join(", ")}. Run: node scripts/asvs-render.mjs`)
      process.exit(1)
    }
    console.log("The ASVS map and the README block match the JSON")
    return
  }
  console.log(`Wrote the ASVS map and the README (${stale.length} files changed)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
