import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import ts from "typescript-5-4"

const root = join(import.meta.dirname, "..")
const declarations = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? declarations(join(dir, entry.name))
      : entry.name.endsWith(".d.ts")
        ? [join(dir, entry.name)]
        : [],
  )

describe("the declarations type-check on the TypeScript floor", () => {
  it("is TypeScript 5.4", () => {
    expect(ts.version.startsWith("5.4.")).toBe(true)
  })

  it("compiles every entry's d.ts with strict, nodenext and no skipLibCheck", () => {
    const dist = join(root, "dist")
    expect(existsSync(dist), "run npm run build first").toBe(true)
    const entries = declarations(dist).filter(
      (file) => !file.includes(`${join("dist", ".dts-cjs")}`),
    )
    expect(entries.length).toBeGreaterThan(5)
    const program = ts.createProgram(entries, {
      noEmit: true,
      strict: true,
      skipLibCheck: false,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      target: ts.ScriptTarget.ES2022,
      types: [],
    })
    const problems = ts
      .getPreEmitDiagnostics(program)
      .map(
        (d) => `${d.file?.fileName ?? ""}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
      )
    expect(problems).toStrictEqual([])
    expect(readFileSync(join(root, "package.json"), "utf8")).toContain("typescript-5-4")
  })
})
