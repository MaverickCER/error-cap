import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { REPO } from "./repo-source.js"

const SKIP = /(^|\/)(node_modules|dist|coverage|reports|\.benchmark-local|\.git|\.stryker-tmp)\//
const TEXT = /\.(md|ts|mts|cts|mjs|cjs|js|json|yml|yaml)$/

function files(): string[] {
  const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
    cwd: REPO,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  })
  return out
    .split("\n")
    .filter((f) => f !== "" && TEXT.test(f) && !SKIP.test(f) && !f.endsWith("package-lock.json"))
}

const UNSCOPED = [
  // A registry, CDN or scanner address of the unscoped name points at a package anyone could publish.
  /(?:unpkg\.com|jsdelivr\.net\/npm|esm\.sh|npmjs\.com\/package|socket\.dev\/npm\/package|shields\.io\/npm\/[a-z]+)\/error-cap\b/,
  /\b(?:bunx|pnpm dlx|yarn dlx)\s+(?:-[\w-]+\s+)*error-cap\b/,
  /\bnpm\s+(?:i|install|add)\s+(?:-[\w-]+\s+)*error-cap\b/,
  /\bnpx\s+(?:-[\w-]+\s+)*error-cap\b/,
  /\b(?:from|import|require)\s*\(?\s*["']error-cap(?:\/[^"']*)?["']/,
]

describe("package name is scoped", () => {
  it("package.json names the scoped package", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { name: string }
    expect(pkg.name).toBe("@maverickcer/error-cap")
  })

  it("no file says the unscoped name as an install, npx or import specifier", () => {
    const hits: string[] = []
    for (const f of files()) {
      if (f === "test/scoped-name.test.ts") continue
      const lines = readFileSync(join(REPO, f), "utf8").split("\n")
      lines.forEach((line, i) => {
        if (UNSCOPED.some((re) => re.test(line))) hits.push(`${f}:${i + 1}: ${line.trim()}`)
      })
    }
    expect(hits).toEqual([])
  })
  it("writes every documented command with the scoped name", () => {
    const hits = ["README.md", "ADOPTION.md", "SECURITY.md", "docs/surface.json"].filter((f) =>
      /`error-cap (docs|report)\b/.test(readFileSync(join(REPO, f), "utf8")),
    )
    expect(hits).toEqual([])
  })
  it("finds a CDN or registry address of the unscoped name", () => {
    const address = ["https://unpkg.com", "error-cap", "dist/index.js"].join("/")
    expect(UNSCOPED.some((re) => re.test(address))).toBe(true)
    expect(UNSCOPED.some((re) => re.test("https://unpkg.com/@maverickcer/error-cap"))).toBe(false)
  })
})
