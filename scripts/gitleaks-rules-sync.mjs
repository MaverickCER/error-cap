#!/usr/bin/env node
// Generates src/gitleaks-rules/gitleaks-rules.generated.ts from the default rule file of gitleaks (MIT, see THIRD_PARTY_NOTICES.md).
//
//   node scripts/gitleaks-rules-sync.mjs            regenerate from the pinned commit
//   node scripts/gitleaks-rules-sync.mjs --check    fail when the generated file differs from a fresh generation
//   node scripts/gitleaks-rules-sync.mjs --latest   report whether the upstream default branch moved past the pin
//   node scripts/gitleaks-rules-sync.mjs --from FILE read the rule file from FILE instead of the network
//
// Each [[rules]] block is read for its id, regex, keywords, entropy and secretGroup. The Go regex is converted to
// a JavaScript one: a leading or inline (?i) becomes the i flag, POSIX classes are expanded, (?P<n> becomes (?<n>.
// A rule that does not compile in JavaScript is left out and listed in the file header with its reason.
import { readFileSync, writeFileSync } from "node:fs"
import * as prettier from "prettier"
import { fileURLToPath } from "node:url"

const PINNED_COMMIT = "5f6ec56cfa6f8c67648d863582c7ae2f206d5c1c"
const RAW = (commit) =>
  `https://raw.githubusercontent.com/gitleaks/gitleaks/${commit}/config/gitleaks.toml`
const OUT = fileURLToPath(
  new URL("../src/gitleaks-rules/gitleaks-rules.generated.ts", import.meta.url),
)

// The template most keyword rules share: a service name near an assignment, then the value in group 1.
const TEMPLATE = new RegExp(
  String.raw`^\(\?i\)\[\\w\.-\]\{0,50\}\?\(\?:(.+?)\)\(\?:\[ \\t\\w\.-\]\{0,20\}\)\[\\s'"\]\{0,3\}\(\?:=\|>\|:\{1,3\}=\|\\\|\\\|\|:\|=>\|\\\?=\|,\)\[\\x60'"\\s=\]\{0,5\}\((.+)\)\(\?:\[\\x60'"\\s;\]\|\\\\\[nr\]\|\$\)$`,
)

const POSIX = {
  alnum: "A-Za-z0-9",
  alpha: "A-Za-z",
  digit: "0-9",
  xdigit: "0-9A-Fa-f",
  upper: "A-Z",
  lower: "a-z",
  word: "A-Za-z0-9_",
  space: "\\s",
  punct: "!-\\/:-@\\[-`{-~",
}

/** True when the parentheses of `text` open and close in order, outside classes and escapes. */
function balanced(text) {
  let depth = 0
  let inClass = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "\\") i++
    else if (inClass) inClass = c !== "]"
    else if (c === "[") inClass = true
    else if (c === "(") depth++
    else if (c === ")" && --depth < 0) return false
  }
  return depth === 0
}

export function parseRules(toml) {
  const rules = []
  let current = null
  let multi = null
  let array = null
  for (const line of toml.split("\n")) {
    if (array !== null) {
      array.text += line
      if (line.includes("]")) {
        current[array.key] = JSON.parse(array.text.replace(/'/g, '"').replace(/,\s*]/, "]"))
        array = null
      }
      continue
    }
    if (multi !== null) {
      const end = line.indexOf("'''")
      if (end === -1) multi.text += `${line}\n`
      else {
        multi.text += line.slice(0, end)
        current[multi.key] = multi.text
        multi = null
      }
      continue
    }
    if (line.startsWith("[[rules]]")) {
      current = {}
      rules.push(current)
      continue
    }
    if (line.startsWith("[")) {
      current = null
      continue
    }
    if (current === null) continue
    const m = /^(\w+) = (.*)$/.exec(line)
    if (m === null) continue
    const [, key, rest] = m
    if (rest.startsWith("'''")) {
      const end = rest.indexOf("'''", 3)
      if (end === -1) multi = { key, text: `${rest.slice(3)}\n` }
      else current[key] = rest.slice(3, end)
    } else if (rest.startsWith('"') && !rest.startsWith('"""')) current[key] = JSON.parse(rest)
    else if (rest.startsWith("[") && !rest.includes("]")) array = { key, text: rest }
    else if (rest.startsWith("[")) current[key] = JSON.parse(rest.replace(/'/g, '"'))
    else current[key] = Number(rest)
  }
  return rules
}

/** The JavaScript source and flags for a Go regex, or a reason it cannot be used. */
export function convert(goSource) {
  let source = goSource
  let flags = "d"
  if (source.includes("(?i)")) {
    flags += "i"
    source = source.replaceAll("(?i)", "")
  }
  if (source.includes("(?s)")) {
    flags += "s"
    source = source.replaceAll("(?s)", "")
  }
  if (source.includes("(?m)")) {
    flags += "m"
    source = source.replaceAll("(?m)", "")
  }
  // A group that turns the case flag off, (?-i:...), is read as an ordinary group: it can only match more text,
  // which hides more. Other inline modifier groups are not understood by every runtime the package supports.
  source = source.replaceAll("(?-i:", "(?:")
  // A group that turns the flag on, (?i:...), makes the whole pattern case-insensitive, which also matches more.
  if (source.includes("(?i:")) {
    source = source.replaceAll("(?i:", "(?:")
    if (!flags.includes("i")) flags += "i"
  }
  if (/\(\?[a-z]*-?[a-z]*:/.test(source.replace(/\(\?:/g, "")))
    return { reason: "inline regexp modifiers are not supported in every runtime" }
  source = source.replace(/\[:(\w+):\]/g, (all, name) => POSIX[name] ?? all)
  source = source.replaceAll("(?P<", "(?<").replaceAll("\\z", "$").replaceAll("\\A", "^")
  try {
    new RegExp(source, `${flags}g`)
  } catch (error) {
    return { reason: String(error.message).replace(/^Invalid regular expression: /, "") }
  }
  return { source, flags: flags.replace("d", "") }
}

export function generate(toml, commit) {
  const rules = parseRules(toml).filter((r) => typeof r.id === "string")
  const used = []
  const skipped = []
  for (const rule of rules) {
    if (typeof rule.regex !== "string") {
      skipped.push([rule.id, "no regex (path rule)"])
      continue
    }
    const keywords = (rule.keywords ?? []).map((k) => String(k).toLowerCase())
    const common = {
      id: rule.id,
      keywords,
      ...(rule.entropy === undefined ? {} : { entropy: rule.entropy }),
      ...(rule.secretGroup === undefined ? {} : { group: rule.secretGroup }),
    }
    const template = TEMPLATE.exec(rule.regex)
    if (template !== null && balanced(template[1]) && balanced(template[2])) {
      const value = convert(`(?i)${template[2]}`)
      const names = convert(`(?i)(?:${template[1]})`)
      if (value.reason !== undefined || names.reason !== undefined) {
        skipped.push([rule.id, value.reason ?? names.reason])
        continue
      }
      used.push({
        ...common,
        names: names.source.slice(3, -1),
        value: value.source,
        flags: value.flags,
      })
      continue
    }
    const converted = convert(rule.regex)
    if (converted.reason !== undefined) skipped.push([rule.id, converted.reason])
    else used.push({ ...common, source: converted.source, flags: converted.flags })
  }
  const lines = used.map((r) => `  ${JSON.stringify(entry(r))},`)
  return [
    "// Generated by scripts/gitleaks-rules-sync.mjs. Do not edit.",
    `// Source: the default rules of gitleaks (MIT licence, see THIRD_PARTY_NOTICES.md) at commit ${commit}.`,
    `// ${rules.length} rules read, ${used.length} converted, ${skipped.length} left out:`,
    ...skipped.map(([id, why]) => `//   ${id}: ${why}`),
    "",
    "/** A converted gitleaks rule. `names` and `value` build the keyword template; `source` is a whole pattern. */",
    "export interface GitleaksRule {",
    "  readonly id: string",
    "  /** Lower-case words, at least one of which must occur in the text before the rule runs. */",
    "  readonly keywords: readonly string[]",
    "  /** Minimum Shannon entropy of the secret, in bits per character. */",
    "  readonly entropy?: number",
    "  /** The capture group that holds the secret. The first group, or the whole match, when absent. */",
    "  readonly group?: number",
    "  readonly flags: string",
    "  readonly names?: string",
    "  readonly value?: string",
    "  readonly source?: string",
    "}",
    "",
    `export const GITLEAKS_COMMIT = ${JSON.stringify(commit)}`,
    `export const GITLEAKS_RULES_READ = ${rules.length}`,
    "",
    "export const GITLEAKS_RULES: readonly GitleaksRule[] = [",
    ...lines,
    "]",
    "",
  ].join("\n")
}

function entry(r) {
  const out = { id: r.id, keywords: r.keywords }
  if (r.entropy !== undefined) out.entropy = r.entropy
  if (r.group !== undefined) out.group = r.group
  out.flags = r.flags
  if (r.names !== undefined) {
    out.names = r.names
    out.value = r.value
  } else out.source = r.source
  return out
}

async function fetchText(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return response.text()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const from = args.indexOf("--from")
  if (args.includes("--latest")) {
    const head = await fetchText("https://api.github.com/repos/gitleaks/gitleaks/commits/master")
    const sha = JSON.parse(head).sha
    console.log(
      sha === PINNED_COMMIT
        ? `up to date at ${sha}`
        : `upstream moved: pinned ${PINNED_COMMIT}, now ${sha}`,
    )
    process.exit(0)
  }
  const toml =
    from === -1 ? await fetchText(RAW(PINNED_COMMIT)) : readFileSync(args[from + 1], "utf8")
  const config = await prettier.resolveConfig(OUT)
  const text = await prettier.format(generate(toml, PINNED_COMMIT), { ...config, filepath: OUT })
  if (args.includes("--check")) {
    const current = readFileSync(OUT, "utf8")
    if (current !== text) {
      console.error(
        "src/gitleaks-rules/gitleaks-rules.generated.ts differs from a fresh generation. Run: node scripts/gitleaks-rules-sync.mjs",
      )
      process.exit(1)
    }
    console.log("gitleaks rules are in sync")
  } else {
    writeFileSync(OUT, text)
    console.log(`wrote ${OUT}`)
  }
}
