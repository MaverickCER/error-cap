// Runs the small `@maverickcer/error-cap/result` entry (dist/result.js) in Chromium.
// It serves dist/ from a local static server, loads it as an ES module in a page, and checks
// that guard, fail and isError work and that no thrown text reaches the result.
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

const root = fileURLToPath(new URL("../../dist/", import.meta.url))
const page = `<!doctype html><meta charset="utf-8"><title>smoke</title>
<script type="module">
import { guard, fail, isError, defineError } from "/result.js"
const Named = defineError({ namespace: "SMOKE", code: "STORE_FAILED", category: "database", audience: "maintainer" })
const [, guarded] = await guard(async () => { throw new Error("password=hunter2") }, { definition: Named })
const failed = fail(Named)
window.__smoke = {
  code: guarded?.identity.code,
  leaked: JSON.stringify(guarded).includes("hunter2"),
  isError: isError(guarded, Named) && isError(failed[1], Named),
}
</script>`

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" }).end(page)
    return
  }
  const file = join(root, normalize(url.pathname).replace(/^(\.\.[/\\])+/, ""))
  if (!file.startsWith(root)) return res.writeHead(403).end()
  try {
    const body = await readFile(file)
    const type = extname(file) === ".js" ? "text/javascript" : "application/octet-stream"
    res.writeHead(200, { "content-type": type }).end(body)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const { port } = server.address()

const browser = await chromium.launch()
let result
try {
  const tab = await browser.newPage()
  const problems = []
  tab.on("pageerror", (e) => problems.push(String(e)))
  await tab.goto(`http://127.0.0.1:${port}/`)
  await tab.waitForFunction(() => globalThis.__smoke !== undefined, null, { timeout: 15000 })
  result = await tab.evaluate(() => globalThis.__smoke)
  if (problems.length > 0) result = { ...result, problems }
} finally {
  await browser.close()
  server.close()
}
const ok =
  result.code === "SMOKE.STORE_FAILED" &&
  result.leaked === false &&
  result.isError === true &&
  result.problems === undefined
console.log("chromium", ok ? "OK" : "FAIL", JSON.stringify(result))
process.exit(ok ? 0 : 1)
