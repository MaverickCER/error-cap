// Writes the published error pages: errors/<CODE>/index.html for every definition the package carries, so each
// default `docs` address answers, and errors/index.html that lists them. The text is the report's own Markdown,
// turned into headings, tables and paragraphs.
// Run after `npm run build`: node scripts/build-error-pages.mjs [out-dir], default "docs".
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { databaseErrors } from "../dist/database.js"
import { networkErrors } from "../dist/fetch.js"
import { VALIDATION_INVALID_INPUT } from "../dist/standard-schema.js"
import { stripeErrors } from "../dist/stripe.js"
import { planErrorReport } from "../dist/tooling.js"

const escape = (text) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  )

const page = (title, body) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(title)}</title>
    <style>
      body { font-family: system-ui, sans-serif; line-height: 1.5; margin: 2rem auto; max-width: 48rem; padding: 0 1rem; }
      main { overflow-wrap: anywhere; }
      table { border-collapse: collapse; }
      th, td { border: 1px solid; padding: 0.25rem 0.5rem; text-align: left; }
    </style>
  </head>
  <body>
    <main>
${body}
    </main>
  </body>
</html>
`

/** A line of the report's Markdown as HTML: backslash escapes dropped, code spans marked. */
const inline = (text) =>
  escape(text.replace(/\\([\\`*_{}[\]()#+.!|<>~-])/g, "$1")).replace(
    /`([^`]*)`/g,
    "<code>$1</code>",
  )

/** A two-column table: the header row, the divider, then one row per field. */
function table(lines) {
  const cells = (line) =>
    line
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => inline(c.trim()))
  const [head, , ...rows] = lines.map(cells)
  const row = ([name, ...rest]) =>
    `<tr><th scope="row">${name}</th>${rest.map((c) => `<td>${c}</td>`).join("")}</tr>`
  return [
    "<table>",
    `<thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead>`,
    `<tbody>${rows.map(row).join("")}</tbody>`,
    "</table>",
  ].join("\n")
}

/** The report's Markdown, block by block: headings, tables, lists and paragraphs. */
function html(markdown) {
  return markdown
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block !== "")
    .map((block) => {
      const lines = block.split("\n")
      const heading = /^(#{1,3}) (.*)$/.exec(block)
      if (heading) return `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`
      if (block.startsWith("|")) return table(lines)
      if (lines.every((line) => line.startsWith("- ")))
        return `<ul>${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`
      return `<p>${lines.map(inline).join("\n")}</p>`
    })
    .join("\n")
}

/** Writes the pages under `out`/errors and returns the codes written. */
export async function buildErrorPages(out) {
  // The report adds the CORE definitions itself.
  const definitions = [databaseErrors, stripeErrors, networkErrors]
    .flatMap((catalog) => Object.values(catalog))
    .concat(VALIDATION_INVALID_INPUT)
  const plan = planErrorReport({ package: "@maverickcer/error-cap", sources: definitions })
  const codes = []
  for (const file of plan.files) {
    const code = /^errors\/([A-Z0-9_.]+)\.md$/.exec(file.path)?.[1]
    if (code === undefined) continue
    mkdirSync(join(out, "errors", code), { recursive: true })
    writeFileSync(
      join(out, "errors", code, "index.html"),
      page(code, `<p><a href="../">All error codes</a></p>\n${html(file.text)}`),
    )
    codes.push(code)
  }
  const links = codes.map((code) => `        <li><a href="${code}/">${code}</a></li>`).join("\n")
  writeFileSync(
    join(out, "errors", "index.html"),
    page("Error codes", `      <h1>Error codes</h1>\n      <ul>\n${links}\n      </ul>`),
  )
  return codes
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const codes = await buildErrorPages(resolve(process.argv[2] ?? "docs"))
  console.log(`wrote ${codes.length} error pages`)
}
