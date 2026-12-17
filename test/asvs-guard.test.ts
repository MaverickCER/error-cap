import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, it } from "vitest"
import { readSource, REPO } from "./repo-source.js"

// The OWASP ASVS 5.0 map: specs/asvs.json is the source, scripts/asvs-render.mjs renders specs/asvs.md and the README
// block, and scripts/asvs-guard.mjs says what is wrong with the map. Whether a cited test passes is what running the
// whole suite answers.

const ROOT = resolve(__dirname, "..")

interface Row {
  readonly id: string
  readonly level: number
  readonly applicability: string
}
interface Percentages {
  readonly applicable: number
  readonly met: number
  readonly covered: number
  readonly metPercent: number
  readonly coveredPercent: number
}
interface Guard {
  allProblems(map: unknown, root: string): string[]
  level1Failures(map: unknown, root: string): string[]
  percentages(map: unknown): Record<number, Percentages>
  claimWordsIn(text: string): string[]
  isAssisted(row: Row): boolean
}
interface Render {
  renderAll(options: { root: string }): { problems: string[]; stale: string[] }
  LINE: string
}
const load = async <T>(name: string): Promise<T> =>
  (await import(pathToFileURL(join(ROOT, "scripts", name)).href)) as T
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sourceFiles(path) : [path]
  })
const guard = await load<Guard>("asvs-guard.mjs")
const render = await load<Render>("asvs-render.mjs")
const text = (file: string): string => readFileSync(join(ROOT, file), "utf8")
const map = JSON.parse(text("specs/asvs.json")) as { readonly rows: readonly Row[] }

describe("the ASVS 5.0 map", () => {
  it("holds every requirement, each row filled in, with evidence and pointers that exist", () => {
    expect(map.rows).toHaveLength(345)
    expect(guard.allProblems(map, REPO)).toEqual([])
  })

  it("keeps specs/asvs.md and the README block equal to what the map renders", () => {
    expect(render.renderAll({ root: ROOT }).stale).toEqual([])
  })

  // 15.2.1 stays open: no released standard this package pins checks remediation time frames.
  it("shows Level 1 as incomplete while the dependency remediation row is open", () => {
    expect(guard.level1Failures(map, ROOT)).toEqual(["v5.0.0-15.2.1: Level 1 row is partial"])
    expect(text("README.md")).toContain("Level 1 is not complete")
    expect(text("README.md")).not.toContain(render.LINE)
    expect(text("README.md")).not.toContain("further Level 1 requirements itself")
  })

  it("meets the other 0.1.0 targets: one open Level 1 row, Level 2 at least 80% covered", () => {
    const share = guard.percentages(map)
    expect((share[1]?.applicable ?? 0) - (share[1]?.covered ?? 0)).toBe(1)
    expect(share[2]?.coveredPercent).toBeGreaterThanOrEqual(80)
  })

  it("tells the app what stays its duty for every host-app row", () => {
    const rows = map.rows.filter((row) => row.applicability === "consumer")
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows)
      expect(text("README.md")).toContain(`- ${row.id.replace("v5.0.0-", "")}: `)
  })

  it("refuses a host row that does not give all four answers", () => {
    const rows = map.rows.map((row, i) =>
      i === 0
        ? {
            ...row,
            applicability: "not applicable",
            status: "not applicable",
            scope: "host",
            reason: "no sign-in",
          }
        : row,
    )
    expect(guard.allProblems({ ...map, rows }, ROOT).join()).toContain("four answers")
  })

  it("never calls the package certified or compliant", () => {
    for (const file of ["README.md", "specs/asvs.md"])
      expect(guard.claimWordsIn(text(file)), file).toEqual([])
  })
})

describe("evidence the map relies on that no other test covers", () => {
  it("src builds and runs no code from text", () => {
    for (const file of sourceFiles(join(REPO, "src"))) {
      const text = readSource(file)
      expect(text, file).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(|(?<![\w.])Function\s*\(/)
    }
  })

  it("the published files list holds no source control metadata", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files?: string[] }
    expect(Array.isArray(pkg.files)).toBe(true)
    for (const entry of pkg.files ?? []) expect(entry).not.toMatch(/(^|\/)\.(git|svn|hg)(\/|$)/)
  })
  it("lint requires strict equality", () => {
    expect(text("eslint.config.js")).toMatch(/eqeqeq: "error"|"eqeqeq"|eqeqeq:/)
  })
})
