import { ownView } from "../built/index.js"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import type * as TS from "typescript"
import { createNormalizer } from "../normalize/index.js"
import type { DefinitionSource, ErrorDefinition } from "../definitions/index.js"

/** Options for {@link syncDocs}. */
export interface DocsOptions {
  /** Path to the project's tsconfig.json. */
  readonly project: string
  /** The definitions or catalogs that declare every error code the project can return. */
  readonly definitions: readonly DefinitionSource[]
  /** `check` reports and changes nothing; `write` updates the doc comments. */
  readonly mode: "check" | "write"
  /**
   * With `write`, also remove `@error` lines whose code the function can no longer return.
   * @defaultValue false
   */
  readonly prune?: boolean
  /**
   * Only files whose absolute path passes this test.
   * @defaultValue Every source file that is not a story, a test or inside a `test` folder of the project.
   */
  readonly include?: (file: string) => boolean
}

/** One error code found on one function, reported as unregistered or stale. */
export interface DocsFinding {
  /** The absolute path of the source file. */
  readonly file: string
  /** The name of the exported function or variable. */
  readonly name: string
  /** The error code, for example "STRIPE.RATE_LIMITED". */
  readonly code: string
}

/** What {@link syncDocs} found, and what it wrote in `write` mode. */
export interface DocsResult {
  /** How many source files were scanned. */
  readonly files: number
  /** How many exported functions were checked. */
  readonly functions: number
  /** Functions with no doc comment, so there is nothing to update. */
  readonly undocumented: readonly {
    /** The absolute path of the source file. */
    readonly file: string
    /** The name of the function. */
    readonly name: string
  }[]
  /** Codes a function can return that no definition declares. They block `--check`. */
  readonly unregistered: readonly DocsFinding[]
  /** `@error` lines naming a code the function cannot return by type. Reported; removed only with `prune`. */
  readonly stale: readonly DocsFinding[]
  /** Files whose comments differ from what the definitions say. */
  readonly drift: readonly {
    /** The absolute path of the source file. */
    readonly file: string
    /** The name of the function. */
    readonly name: string
    /** The codes whose `@error` lines were missing and are added. */
    readonly added: readonly string[]
    /** The codes whose existing `@error` lines were marked or re-marked. */
    readonly annotated: readonly string[]
  }[]
  /** The files that were rewritten. Empty in `check` mode. */
  readonly written: readonly string[]
  /** True when nothing is unregistered or drifted, and no stale tag is left in the files. */
  readonly ok: boolean
}

// The second branch also removes marks written by hand in another shape.
const MARK = /\s*\[error-cap: (?:id=.*; level=[a-z]+; next=[a-z-]+|[^\]]*)\]\s*$/
const TAG = /^\s*\*\s*@error\s+(\S+)/
// A `/**/` is an empty plain comment, not a doc comment.
const DOC = /^\/\*\*(?!\/)[\s\S]*\*\/$/

/** Removes every mark at the end of a line, including ones repeated by hand or by an earlier run. */
function unmarked(line: string): string {
  const next = line.replace(MARK, "")
  return next === line ? line : unmarked(next)
}

/** Definition text goes on one comment line and must not close the comment. */
function inline(text: string): string {
  return text.replace(/\s+/g, " ").replaceAll("*/", "*\\/")
}

function bracket(d: ErrorDefinition): string {
  const next = ownView(d).troubleshooting?.action ?? "none"
  return `[error-cap: id=${inline(d.messageId)}; level=${d.level}; next=${next}]`
}

interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

type Group = { first: number; last: number; code: string; tail: string }
/** What `updateComment` returns: the new comment text and which tags it added, annotated or found stale. */
export interface CommentUpdate {
  /** The comment after the edit. Equal to the input when nothing changed. */
  readonly text: string
  /** Codes whose `@error` line was added. */
  readonly added: string[]
  /** Codes whose existing `@error` line got a new annotation. */
  readonly annotated: string[]
  /** Codes with an `@error` line that no longer appears in the function's types. */
  readonly stale: string[]
}

/**
 * Splits a doc comment so that the opening marker, each tag and the closing marker sit on their own lines.
 * Tags can then be changed without touching either marker.
 */
function blockLines(comment: string): { lines: string[]; indent: string } {
  const raw = comment.split(/\r?\n/)
  const indent = /^(\s*)\*/.exec(String(raw[1]))?.[1] ?? " "
  if (raw.length === 1) {
    const body = comment.slice(3, -2).trim()
    const middle = body === "" ? [] : [`${indent}* ${body}`]
    return { indent, lines: ["/**", ...middle, `${indent}*/`] }
  }
  const lines = raw.flatMap((line, i) => {
    if (i === 0) return line.replace(/^\/\*\*\s*(?=@error\b)/, `/**\n${indent}* `).split("\n")
    if (i < raw.length - 1) return [line]
    const content = line.slice(0, -2).trimEnd()
    return /^\s*\**$/.test(content) ? [line] : [content, `${indent}*/`]
  })
  return { indent, lines }
}

/** A tag continues until a closing marker, another tag or a blank comment line. */
function endsTag(line: string): boolean {
  return /^\s*\*\s*(@|$)/.test(line) || line.endsWith("*/")
}

function findGroups(lines: readonly string[]): Group[] {
  const groups: Group[] = []
  let open: Group | undefined
  for (const [i, line] of lines.entries()) {
    if (open !== undefined && !endsTag(line)) {
      open.last = i
      open.tail = line
      continue
    }
    const m = TAG.exec(line)
    open = m === null ? undefined : { first: i, last: i, code: String(m[1]), tail: line }
    if (open !== undefined) groups.push(open)
  }
  return groups
}

/** Marks or prunes each existing tag, working from the bottom so earlier indexes stay valid. */
function reviseGroups(
  out: string[],
  groups: readonly Group[],
  want: ReadonlySet<string>,
  find: (code: string) => ErrorDefinition | undefined,
  prune: boolean,
): { have: Set<string>; annotated: string[]; stale: string[] } {
  const have = new Set<string>()
  const annotated: string[] = []
  const stale: string[] = []
  for (const g of [...groups].reverse()) {
    have.add(g.code)
    if (!want.has(g.code)) {
      stale.push(g.code)
      if (prune) out.splice(g.first, g.last - g.first + 1)
      continue
    }
    const def = find(g.code)
    if (def === undefined) continue
    const next = `${unmarked(g.tail)} ${bracket(def)}`
    if (g.tail !== next) {
      out[g.last] = next
      annotated.push(g.code)
    }
  }
  return { have, annotated, stale }
}

/**
 * Without existing tags, new ones go after the last `@param` or `@returns` entry.
 * The result is -1 when nothing follows that entry, which places them before the closing marker.
 */
function insertionAfterParams(out: readonly string[]): number {
  // The closing marker matches neither pattern, so it needs no exclusion.
  let start = out.length
  for (const [i, line] of out.entries()) if (/^\s*\*\s*@(returns?|param)\b/.test(line)) start = i
  return out.findIndex((line, i) => i > start && /^\s*\*\s*(@|$)/.test(line))
}

/** After the last tag, or at the end of the comment when pruning removed it. */
function insertionPoint(
  out: readonly string[],
  removed: number,
  last: Group | undefined,
  pruned: boolean,
): number {
  if (last === undefined) return insertionAfterParams(out)
  return pruned ? out.length - 1 : last.last + 1 - removed
}

function tagLine(indent: string, code: string, def: ErrorDefinition): string {
  return `${indent}* @error ${code} - ${inline(def.publicMessage)} ${bracket(def)}`
}

/**
 * Rewrites one JSDoc block: marks each known `@error` line and adds missing ones. Pure string work.
 *
 * @param comment - The full comment text, from the opening marker to the closing marker.
 * @param codes - The error codes the function can return.
 * @param find - Looks up a definition by code, or returns undefined for an unknown code.
 * @param prune - Remove `@error` lines whose code is not in `codes`.
 * @returns The new comment text, the codes added, the codes annotated and the stale codes.
 * The text is the input when no tag changed or when the input is not a doc comment.
 * @remarks Runtimes: Node.js only.
 * @example
 * ```ts
 * import { updateComment } from "@maverickcer/error-cap/docs"
 *
 * const result = updateComment("/** Saves it. *\/", [], () => undefined, false)
 * console.log(result.added) // []
 * ```
 */
export function updateComment(
  comment: string,
  codes: readonly string[],
  find: (code: string) => ErrorDefinition | undefined,
  prune: boolean,
): CommentUpdate {
  if (!DOC.test(comment)) return { text: comment, added: [], annotated: [], stale: [] }
  const { lines, indent } = blockLines(comment)
  const groups = findGroups(lines)
  const out = [...lines]
  const want = new Set(codes)
  const { have, annotated, stale } = reviseGroups(out, groups, want, find, prune)
  const added: string[] = []
  const fresh: string[] = []
  for (const code of codes) {
    const def = have.has(code) ? undefined : find(code)
    if (def === undefined) continue
    added.push(code)
    fresh.push(tagLine(indent, code, def))
  }
  const last = groups.at(-1)
  const pruned = prune && last !== undefined && !want.has(last.code)
  out.splice(insertionPoint(out, lines.length - out.length, last, pruned), 0, ...fresh)
  const changed = added.length > 0 || annotated.length > 0 || (prune && stale.length > 0)
  const eol = comment.includes("\r\n") ? "\r\n" : "\n"
  return { text: changed ? out.join(eol) : comment, added, annotated, stale }
}

function loadTypescript(project: string): typeof TS {
  const req = createRequire(resolve(project))
  let found: string
  try {
    found = req.resolve("typescript", Object.create(null) as { paths?: string[] })
  } catch {
    throw new TypeError(
      "The docs command reads your source with the TypeScript compiler: install it with: npm install --save-dev typescript",
    )
  }
  return req(found) as typeof TS
}

type Finder = (code: string) => ErrorDefinition | undefined

function collectLiterals(t: TS.Type, out: Set<string>): void {
  if (t.isUnion()) for (const m of t.types) collectLiterals(m, out)
  else if (t.isStringLiteral()) out.add(t.value)
}

/** Adds the literal codes carried by an error-shaped type: a `code` field or an `identity.code` field. */
function collectOwnCodes(checker: TS.TypeChecker, type: TS.Type, out: Set<string>): void {
  const code = type.getProperty("code")
  const marker = type.getProperty("retryable") ?? type.getProperty("audience")
  if (code !== undefined && marker !== undefined)
    collectLiterals(checker.getTypeOfSymbol(code), out)
  const identity = type.getProperty("identity")
  if (identity === undefined) return
  const inner = checker.getTypeOfSymbol(identity).getProperty("code")
  if (inner !== undefined && type.getProperty("category") !== undefined)
    collectLiterals(checker.getTypeOfSymbol(inner), out)
}

function codesOf(
  checker: TS.TypeChecker,
  type: TS.Type,
  depth: number,
  seen: Map<TS.Type, number>,
  out: Set<string>,
): void {
  // A type met again nearer the top is read again: the first visit may have stopped at the depth limit.
  if (depth > 8 || depth >= (seen.get(type) ?? Infinity)) return
  seen.set(type, depth)
  const again = (t: TS.Type): void => codesOf(checker, t, depth + 1, seen, out)
  const before = out.size
  if (type.isUnion() || type.isIntersection()) for (const t of type.types) again(t)
  if (type.isUnion()) {
    // A result union such as `{ ok: false; error: E }` carries its codes in `error`.
    for (const member of type.types) {
      const error = member.getProperty("error")
      if (error !== undefined) again(checker.getTypeOfSymbol(error))
    }
    // The alias arguments are read only when the members show nothing: a filtering alias names codes it removes.
    if (out.size > before) return
  } else {
    collectOwnCodes(checker, type, out)
    // The list is empty for a type that is not a generic reference.
    for (const arg of checker.getTypeArguments(type as TS.TypeReference)) again(arg)
  }
  for (const arg of type.aliasTypeArguments ?? []) again(arg)
}

function createProgram(
  ts: typeof TS,
  project: string,
): { program: TS.Program; configPath: string } {
  const configPath = resolve(project)
  const read = ts.readConfigFile(configPath, ts.sys.readFile)
  const newline = "\n"
  if (read.error !== undefined)
    throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, newline))
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath))
  if (parsed.errors.length > 0)
    throw new Error(
      parsed.errors
        .map((e) => ts.flattenDiagnosticMessageText(e.messageText, newline))
        .join(newline),
    )
  return { program: ts.createProgram(parsed.fileNames, parsed.options), configPath }
}

/** TypeScript names files with `/` on every system, so paths are compared in that form. */
function toSlashes(path: string): string {
  return path.replaceAll("\\", "/")
}

/** Takes the path relative to the project, so folders above the project do not matter. */
function defaultInclude(f: string): boolean {
  return !/\.(test|stories|contracts\.test)\.[cm]?[tj]sx?$/.test(f) && !/(^|\/)test\//.test(f)
}

interface Target {
  readonly node: TS.Node
  readonly id: TS.BindingName
}

function isExported(ts: typeof TS, stmt: TS.Statement): boolean {
  return (
    ts.canHaveModifiers(stmt) &&
    ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true
  )
}

/** Exported function declarations and exported variable declarations, in source order. */
function exportedTargets(ts: typeof TS, sf: TS.SourceFile): Target[] {
  const targets: Target[] = []
  for (const stmt of sf.statements) {
    if (!isExported(ts, stmt)) continue
    if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined)
      targets.push({ node: stmt, id: stmt.name })
    else if (ts.isVariableStatement(stmt))
      for (const d of stmt.declarationList.declarations) targets.push({ node: d, id: d.name })
  }
  return targets
}

interface Totals {
  files: number
  functions: number
  readonly undocumented: { file: string; name: string }[]
  readonly unregistered: DocsFinding[]
  readonly stale: DocsFinding[]
  readonly drift: { file: string; name: string; added: string[]; annotated: string[] }[]
  readonly written: string[]
}

interface FileContext {
  readonly ts: typeof TS
  readonly checker: TS.TypeChecker
  readonly find: Finder
  readonly options: DocsOptions
  readonly totals: Totals
  readonly file: string
  readonly text: string
  readonly edits: Edit[]
  readonly visited: Set<TS.Symbol>
}

/**
 * The doc comment nearest above the declaration. Overloads are visited once, at the first one,
 * which is where their shared comment sits.
 */
function leadingDocRange(ctx: FileContext, decl: TS.Node): TS.CommentRange | undefined {
  const { ts, text } = ctx
  const stmt = ts.isVariableDeclaration(decl) ? decl.parent.parent : decl
  const ranges = ts.getLeadingCommentRanges(text, stmt.getFullStart()) ?? []
  return [...ranges].reverse().find((r) => DOC.test(text.slice(r.pos, r.end)))
}

function editComment(
  ctx: FileContext,
  name: string,
  range: TS.CommentRange,
  found: ReadonlySet<string>,
): void {
  const { file, text, totals, options } = ctx
  const comment = text.slice(range.pos, range.end)
  const result = updateComment(
    comment,
    [...found].sort(),
    ctx.find,
    options.prune === true && options.mode === "write",
  )
  for (const code of result.stale) totals.stale.push({ file, name, code })
  if (result.text === comment) return
  totals.drift.push({ file, name, added: result.added, annotated: result.annotated })
  // A one-line comment has no line ending of its own to copy, so it takes the file's.
  const replacement =
    !comment.includes("\n") && text.includes("\r\n")
      ? result.text.replaceAll("\n", "\r\n")
      : result.text
  ctx.edits.push({ start: range.pos, end: range.end, text: replacement })
}

function visitTarget(ctx: FileContext, target: Target): void {
  const { checker, totals, file } = ctx
  const { node, id } = target
  // A destructuring pattern has no symbol of its own, so it is skipped here.
  const sym = checker.getSymbolAtLocation(id)
  if (sym === undefined || ctx.visited.has(sym)) return
  ctx.visited.add(sym)
  const name = id.getText()
  const signatures = checker.getTypeOfSymbolAtLocation(sym, node).getCallSignatures()
  if (signatures.length === 0) return
  totals.functions++
  const found = new Set<string>()
  for (const s of signatures)
    codesOf(checker, checker.getReturnTypeOfSignature(s), 0, new Map(), found)
  const range = leadingDocRange(ctx, node)
  for (const code of found)
    if (ctx.find(code) === undefined) totals.unregistered.push({ file, name, code })
  if (range !== undefined) editComment(ctx, name, range, found)
  else if (found.size > 0) totals.undocumented.push({ file, name })
}

/** Overloads share one comment, so one edit is kept per range; edits apply from the end of the file. */
function applyEdits(text: string, edits: readonly Edit[]): string | undefined {
  const unique = new Map<number, Edit>()
  for (const e of edits) unique.set(e.start, e)
  if (unique.size === 0) return undefined
  let next = text
  for (const e of [...unique.values()].sort((a, b) => b.start - a.start))
    next = next.slice(0, e.start) + e.text + next.slice(e.end)
  return next
}

/** Writes the new text, keeping a byte order mark. A file that is not UTF-8 is left as it is. */
function writeSource(file: string, before: string, after: string): void {
  const raw = readFileSync(file)
  const mark = raw.toString("utf8").startsWith("\uFEFF") ? "\uFEFF" : ""
  if (!raw.equals(Buffer.from(mark + before)))
    throw new Error(`${file} is not UTF-8, so it was not rewritten.`)
  writeFileSync(file, mark + after)
}

/**
 * Reads each exported function's typed error codes and keeps its `@error` doc lines in step with the definitions.
 * Use it in a check step so docs cannot drift from the code, and in write mode to fix them.
 *
 * @param options - The tsconfig path, the definitions, the mode and the optional prune and include settings.
 * @returns A frozen result with counts, the findings and the files written.
 * @throws Error when the tsconfig cannot be read or has errors, or when a file to rewrite is not UTF-8.
 * @remarks Runtimes: Node.js only.
 * It loads the TypeScript compiler from the project being scanned, so the project must have `typescript` installed.
 * @example
 * ```ts
 * import { syncDocs } from "@maverickcer/error-cap/docs"
 * import { stripeErrors } from "@maverickcer/error-cap/stripe"
 *
 * const result = syncDocs({
 *   project: "tsconfig.json",
 *   definitions: [stripeErrors],
 *   mode: "check",
 * })
 * if (!result.ok) console.log(result.drift)
 * ```
 */
export function syncDocs(options: DocsOptions): DocsResult {
  const given = options
  options = ownView(options)
  const ts = loadTypescript(options.project)
  const { program, configPath } = createProgram(ts, options.project)
  const checker = program.getTypeChecker()
  const registry = createNormalizer({ definitions: options.definitions }).definitions
  const find: Finder = (code) => registry.find(code)
  const root = `${toSlashes(dirname(configPath))}/`
  const totals: Totals = {
    files: 0,
    functions: 0,
    undocumented: [],
    unregistered: [],
    stale: [],
    drift: [],
    written: [],
  }

  for (const sf of program.getSourceFiles()) {
    const file = sf.fileName
    if (sf.isDeclarationFile || !file.startsWith(root)) continue
    const local = file.slice(root.length)
    if (/(^|\/)node_modules\//.test(local)) continue
    const include = options.include
    const own = include && (Reflect.apply(include, given, [file]) as boolean | undefined)
    if (!(own ?? defaultInclude(local))) continue
    totals.files++
    const text = sf.getFullText()
    const ctx: FileContext = {
      ts,
      checker,
      find,
      options,
      totals,
      file,
      text,
      edits: [],
      visited: new Set(),
    }
    for (const target of exportedTargets(ts, sf)) visitTarget(ctx, target)
    const next = options.mode === "write" ? applyEdits(text, ctx.edits) : undefined
    if (next !== undefined) {
      writeSource(file, text, next)
      totals.written.push(file)
    }
  }
  const { files, functions, undocumented, unregistered, stale, drift, written } = totals
  // A pruned tag also shows up as drift, so a run that removed one is not ok either.
  const ok = unregistered.length === 0 && drift.length === 0 && stale.length === 0
  return Object.freeze({ files, functions, undocumented, unregistered, stale, drift, written, ok })
}
