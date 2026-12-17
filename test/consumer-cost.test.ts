import { readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"
import { describe, expect, it } from "vitest"

/** What an app's bundle pays, minified and compressed, for the named imports from a built entry. */
async function cost(code: string): Promise<number> {
  const result = await build({
    stdin: { contents: code, resolveDir: process.cwd() },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "neutral",
    write: false,
  })
  return gzipSync(result.outputFiles[0]?.contents ?? new Uint8Array()).length
}

describe("the size a consumer pays", () => {
  const readme = readFileSync("README.md", "utf8")
  it.each([
    [
      "result entry",
      `import {ok,err,defineError} from "./dist/result.js";console.log(ok,err,defineError)`,
      21,
    ],
    [
      "root entry",
      `import {normalizeError,toClientError} from "./dist/index.js";console.log(normalizeError,toClientError)`,
      26,
    ],
  ])("the %s stays within the figure README states", async (_name, code, stated) => {
    const kib = (await cost(code)) / 1024
    expect(kib).toBeLessThanOrEqual(stated)
    // A figure far above the real one is as wrong as one below it.
    expect(kib).toBeGreaterThan(stated - 2)
    expect(readme).toContain(`${stated} KiB`)
  })
})

describe("the dependency update time frames are written down", () => {
  it("SECURITY.md gives a time for each severity and for routine updates", () => {
    const text = readFileSync("SECURITY.md", "utf8")
    for (const line of [
      "Critical: 7 days",
      "High: 14 days",
      "Moderate: 30 days",
      "Low: 90 days",
      "every week",
    ])
      expect(text).toContain(line)
  })
})

describe("the published package holds only what an app needs", () => {
  it("lists the built code, the root documents and the licence", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { files: string[] }
    expect(manifest.files).toEqual(["dist", "/*.md", "redaction-corpus.json", "LICENSE"])
  })
})
