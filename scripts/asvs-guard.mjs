/**
 * The OWASP ASVS guard: reads a requirement map (`specs/asvs.json`) and answers what is wrong with it, as plain
 * sentences. Dependency-free ESM so any package can copy this file beside `asvs-render.mjs` and call it from dev
 * tooling; it imports nothing outside `node:`.
 *
 * Row schema (one row per ASVS requirement, ids `v5.0.0-<chapter>.<section>.<requirement>`):
 *
 * - `id`, `level` (1, 2 or 3), `chapter`, `text`: read from the OWASP source, never written by hand.
 * - `applicability`: `applies` (the package does it), `consumer` (the host application does it) or `not applicable`.
 * - `status`: `met`, `partial`, `planned`, `consumer` or `not applicable`.
 * - `evidence`: for `applies`, a list of `{ test, title }` (a test file and the exact title of an `it` or `test` in
 *   it) or `{ doc, heading }` (a Markdown file and a heading in it).
 * - `pointer`: for `consumer`, `file.md#Heading` naming the section that tells the application how.
 * - `reason`: for `not applicable`, why.
 * - `gap` and `next`: for `partial` and `planned`, what is missing and the next step.
 * - `note`: optional, one sentence of context shown beside the evidence.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export const STATUSES = ["met", "partial", "planned", "consumer", "not applicable"]
export const APPLICABILITIES = ["applies", "consumer", "not applicable"]
export const LEVELS = [1, 2, 3]
/** The status values an `applies` row may hold. */
const APPLIES_STATUSES = ["met", "partial", "planned"]
/** The statuses a Level 1 row may hold while the public Level 1 line is shown. */
const LEVEL_1_STATUSES = ["met", "consumer", "not applicable"]
const ID = /^v\d+\.\d+\.\d+-\d+\.\d+\.\d+$/

/** The four answers that make a requirement the host application's alone. */
export const HOST_ANSWERS = [
  "No package code generates, stores, checks, sends or configures it",
  "no option, hook or default can satisfy or break it",
  "creates no listener and sets no TLS option",
  "hands the app no value",
]

/** Words a README or site must not use about the standard: they claim an outcome the package cannot give. */
export const CLAIM_WORDS = [
  "certified",
  "compliant with",
  "guarantees",
  "verified by a third party",
]

/** The slug a Markdown renderer gives a heading. */
export function slug(heading) {
  return heading
    .toLowerCase()
    .replaceAll(/[^a-z0-9 -]/g, "")
    .replaceAll(" ", "-")
}

/** The slugs of every heading in a Markdown text. */
function headingSlugs(text) {
  return new Set([...text.matchAll(/^#+\s+(.*?)\s*$/gm)].map((match) => slug(match[1])))
}

/** Whether a test file holds an `it` or `test` with exactly this title. */
function holdsTitle(source, title) {
  const escaped = title.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // `it("title"`, and the call that follows the table of `it.each(table)("title"`.
  return new RegExp(`(?:\\b(?:it|test)|\\))\\(\\s*["'\`]${escaped}["'\`]`).test(source)
}

/** The problems with one evidence entry, as plain sentences. */
function evidenceProblems(entry, root) {
  if (entry === null || typeof entry !== "object") return ["an evidence entry is not an object"]
  if (typeof entry.test === "string") {
    const file = path.join(root, entry.test)
    if (!existsSync(file)) return [`test file ${entry.test} does not exist`]
    if (typeof entry.title !== "string" || !holdsTitle(readFileSync(file, "utf8"), entry.title)) {
      return [`${entry.test} holds no test titled ${JSON.stringify(entry.title)}`]
    }
    return []
  }
  if (typeof entry.doc === "string") {
    const file = path.join(root, entry.doc)
    if (!existsSync(file)) return [`document ${entry.doc} does not exist`]
    if (!headingSlugs(readFileSync(file, "utf8")).has(slug(String(entry.heading ?? "")))) {
      return [`${entry.doc} has no heading ${JSON.stringify(entry.heading)}`]
    }
    return []
  }
  return ["an evidence entry names neither a test nor a document"]
}

/**
 * The problems of one row, as plain sentences. A row passes when it has none.
 * @param row - A row of the map.
 * @param root - The repository root that evidence and pointers are read under.
 */
export function rowProblems(row, root) {
  const problems = []
  const at = (text) => problems.push(`${row.id}: ${text}`)
  if (typeof row.id !== "string" || !ID.test(row.id)) at("id is not v<version>-<x>.<y>.<z>")
  if (!APPLICABILITIES.includes(row.applicability))
    at(`applicability ${row.applicability} is not allowed`)
  if (!STATUSES.includes(row.status)) at(`status ${row.status} is not allowed`)
  if (!LEVELS.includes(row.level)) at("level is not 1, 2 or 3")
  if (typeof row.text !== "string" || row.text === "") at("has no requirement text")
  if (row.applicability === "applies") {
    if (!APPLIES_STATUSES.includes(row.status)) at("applies needs status met, partial or planned")
    const evidence = Array.isArray(row.evidence) ? row.evidence : []
    if (row.status !== "planned" && evidence.length === 0) at(`${row.status} needs evidence`)
    for (const entry of evidence) {
      for (const problem of evidenceProblems(entry, root)) at(problem)
    }
  } else if (row.applicability === "consumer") {
    if (row.status !== "consumer") at("consumer needs status consumer")
    for (const entry of Array.isArray(row.evidence) ? row.evidence : []) {
      for (const problem of evidenceProblems(entry, root)) at(problem)
    }
    const [file, heading] = String(row.pointer ?? "").split("#")
    if (!file || !existsSync(path.join(root, file))) at(`pointer file ${file} does not exist`)
    else if (
      heading === undefined ||
      !headingSlugs(readFileSync(path.join(root, file), "utf8")).has(slug(heading))
    ) {
      at(`${file} has no heading ${JSON.stringify(heading)}`)
    }
  } else if (row.applicability === "not applicable") {
    if (row.status !== "not applicable") at("not applicable needs status not applicable")
    if (typeof row.reason !== "string" || row.reason.trim() === "")
      at("not applicable needs a reason")
    if (row.scope !== "host" && row.scope !== "none")
      at('not applicable needs scope "host" or "none"')
    else if (row.scope === "host" && !HOST_ANSWERS.every((part) => row.reason?.includes(part)))
      at("a host row names all four answers in its reason")
  }
  if (row.status === "partial" || row.status === "planned") {
    if (!row.gap || !row.next) at(`${row.status} needs a gap and a next step`)
  }
  return problems
}

/**
 * The problems of the map as a whole: the header, every id once, and the ids matching the lists the map keeps of
 * what the standard holds (`idsByLevel`) and the counts it expects (`expected`). A row removed from `rows` shows up
 * here because the lists still name it.
 */
export function mapProblems(map) {
  const problems = []
  for (const key of ["standard", "version", "source", "read"]) {
    if (typeof map[key] !== "string" || map[key] === "") problems.push(`the map has no ${key}`)
  }
  if (!Array.isArray(map.rows)) return [...problems, "the map has no rows"]
  const ids = map.rows.map((row) => row.id)
  for (const id of ids.filter((each, index) => ids.indexOf(each) !== index)) {
    problems.push(`${id}: appears more than once`)
  }
  for (const level of LEVELS) {
    const rows = map.rows.filter((row) => row.level === level)
    const listed = map.idsByLevel?.[String(level)]
    if (!Array.isArray(listed)) {
      problems.push(`the map lists no Level ${level} ids`)
      continue
    }
    const held = new Set(rows.map((row) => row.id))
    for (const id of listed.filter((each) => !held.has(each))) {
      problems.push(`${id}: Level ${level} row is missing`)
    }
    for (const id of rows.map((row) => row.id).filter((each) => !listed.includes(each))) {
      problems.push(`${id}: is not in the Level ${level} id list`)
    }
    const expected = map.expected?.[String(level)]
    if (typeof expected !== "number") problems.push(`the map expects no Level ${level} count`)
    else if (listed.length !== expected)
      problems.push(`Level ${level} lists ${listed.length} ids, expected ${expected}`)
  }
  return problems
}

/** Every problem of every row. */
export function allProblems(map, root) {
  return [...mapProblems(map), ...map.rows.flatMap((row) => rowProblems(row, root))]
}

/**
 * Whether a consumer row is assisted: the package ships a helper, setting or default for the duty, a named test fails
 * without it, and a line in README.md or docs/ says what remains the app's duty.
 */
export function isAssisted(row) {
  return (
    row.applicability === "consumer" &&
    (row.evidence ?? []).some((entry) => entry.test !== undefined) &&
    /^(README\.md|docs\/[^#]+)#./.test(row.pointer ?? "")
  )
}

/**
 * Everything that stops the public Level 1 line: a missing Level 1 row, a Level 1 row with a problem, and a Level 1
 * row that is partial or planned.
 */
export function level1Failures(map, root) {
  const missing = mapProblems(map).filter((problem) => / Level 1 row is missing$/.test(problem))
  const rows = map.rows.filter((row) => row.level === 1)
  const open = rows
    .filter((row) => !LEVEL_1_STATUSES.includes(row.status))
    .map((row) => `${row.id}: Level 1 row is ${row.status}`)
  const unassisted = rows
    .filter((row) => row.applicability === "consumer" && !isAssisted(row))
    .map((row) => `${row.id}: Level 1 consumer row needs a named test and a README or docs line`)
  return [...missing, ...rows.flatMap((row) => rowProblems(row, root)), ...open, ...unassisted]
}

/** The claim words a text uses, lower-cased, in the order of the list. */
export function claimWordsIn(text) {
  const lower = text.toLowerCase()
  return CLAIM_WORDS.filter((word) => lower.includes(word))
}

/** Counts per level: rows by status and the applicability split. */
export function counts(map) {
  const result = {}
  for (const level of LEVELS) {
    const rows = map.rows.filter((row) => row.level === level)
    const byStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]))
    for (const row of rows) byStatus[row.status] += 1
    const applies = rows.filter((row) => row.applicability === "applies")
    result[level] = {
      total: rows.length,
      byStatus,
      applies: applies.length,
      appliesMet: applies.filter((row) => row.status === "met").length,
    }
  }
  return result
}

/**
 * The share of applicable rows per level. Applicable rows are every row not marked not applicable. A row is met with
 * status `met`, and covered when it is met or an assisted consumer row.
 */
export function percentages(map) {
  const result = {}
  for (const level of LEVELS) {
    const applicable = map.rows.filter(
      (row) => row.level === level && row.applicability !== "not applicable",
    )
    const rows = map.rows.filter((row) => row.level === level)
    const host = rows.filter((row) => row.scope === "host").length
    const none = rows.length - applicable.length - host
    const met = applicable.filter((row) => row.status === "met").length
    const covered = applicable.filter((row) => row.status === "met" || isAssisted(row)).length
    const share = (part) =>
      applicable.length === 0 ? 0 : Math.round((part / applicable.length) * 1000) / 10
    result[level] = {
      applicable: applicable.length,
      met,
      covered,
      assisted: covered - met,
      open: applicable.length - covered,
      host,
      none,
      metPercent: share(met),
      coveredPercent: share(covered),
    }
  }
  return result
}
