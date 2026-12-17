import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")

/** The package's published `files`, as globs of this package: a folder, a root pattern or a file. */
function published(): (path: string) => boolean {
  const files = (
    JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files: string[] }
  ).files
  return (path) =>
    ["package.json", "README.md", "LICENSE", "CHANGELOG.md"].includes(path) ||
    files.some((f) => {
      if (f.startsWith("/*.")) return !path.includes("/") && path.endsWith(f.slice(2))
      return path === f || path.startsWith(`${f}/`)
    })
}

/** Every Markdown file the package publishes: the root files, which the npm page and the installed folder show. */
function markdownFiles(isPublished: (path: string) => boolean): string[] {
  return readdirSync(ROOT).filter((name) => name.endsWith(".md") && isPublished(name))
}

const LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g

describe("the links in the package README and docs work in the npm package", () => {
  const isPublished = published()
  it("points every relative link at a file the package publishes", () => {
    const dead: string[] = []
    for (const file of markdownFiles(isPublished)) {
      const text = readFileSync(join(ROOT, file), "utf8")
      for (const match of text.matchAll(LINK)) {
        const target = (match[1] ?? "").split("#")[0] ?? ""
        if (target === "" || /^\.+$/.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue
        const path = relative(ROOT, resolve(ROOT, dirname(file), target)).replaceAll("\\", "/")
        if (!isPublished(path) || !existsSync(join(ROOT, path))) dead.push(`${file} -> ${target}`)
      }
    }
    expect(dead).toEqual([])
  })
  it("keeps the README's repository links on the GitHub repository", () => {
    const text = readFileSync(join(ROOT, "README.md"), "utf8")
    for (const match of text.matchAll(/github\.com\/(MaverickCER)\/([a-z-]+)\/blob\//gi)) {
      expect(match[1]).toBe("MaverickCER")
      expect(match[2]).toBe("error-cap")
    }
  })
  it("names the scoped package in every README badge", () => {
    const badges = readFileSync(join(ROOT, "README.md"), "utf8")
      .split("\n")
      .filter((l) => l.startsWith("[![") || l.startsWith("![Socket"))
    expect(badges.length).toBeGreaterThan(5)
    for (const line of badges)
      if (/npmjs\.com|socket\.dev|npm\/(v|l)\//.test(line))
        expect(line).toMatch(/%40maverickcer%2Ferror-cap|@maverickcer\/error-cap/)
  })
})
