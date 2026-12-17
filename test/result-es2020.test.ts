import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"

/** Runtime APIs and syntax that ES2020 engines lack. */
const NEWER = [
  [/\bObject\.hasOwn\b/, "Object.hasOwn (ES2022)"],
  [/\.at\(/, "Array/String .at (ES2022)"],
  [/\.replaceAll\(/, "replaceAll (ES2021)"],
  [/\.findLast(Index)?\(/, "findLast (ES2023)"],
  [/\.toSorted\(|\.toReversed\(|\.toSpliced\(|\.with\(/, "change-by-copy arrays (ES2023)"],
  [/\bstructuredClone\b/, "structuredClone (not ES)"],
  [/\bObject\.groupBy\b|\bMap\.groupBy\b/, "groupBy (ES2024)"],
  [/\bAggregateError\b/, "AggregateError (ES2021)"],
  [/\bPromise\.any\b/, "Promise.any (ES2021)"],
  [/\bWeakRef\b|\bFinalizationRegistry\b/, "WeakRef (ES2021)"],
  [/\?\?=|\|\|=|&&=/, "logical assignment (ES2021)"],
  [/\bclass\b[^{]*\{[^}]*\bstatic\s*\{/, "static blocks (ES2022)"],
  [/\bError\([^)]*\{\s*cause\b/, "Error cause option (ES2022)"],
  [/\.\.\.\s*\bawait\b|^\s*await\s/m, "top-level await (ES2022)"],
] as const

function graph(entry: string): string[] {
  const seen = new Set<string>()
  const walk = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const text = readFileSync(file, "utf8")
    for (const m of text.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) {
      walk(join(dirname(file), m[1] ?? ""))
    }
    for (const m of text.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)) {
      walk(join(dirname(file), m[1] ?? ""))
    }
  }
  walk(entry)
  return [...seen]
}

describe("@maverickcer/error-cap/result is ES2020 in the built output", () => {
  for (const entry of ["dist/result.js", "dist/result.cjs"]) {
    it(`${entry} and every chunk it loads use no newer syntax or runtime API`, () => {
      if (!existsSync(entry))
        throw new Error("dist/ is missing: run `npm run build` before the tests.")
      const files = graph(entry)
      expect(files.length).toBeGreaterThan(0)
      for (const file of files) {
        const code = readFileSync(file, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/^\s*\/\/.*$/gm, "")
        for (const [pattern, name] of NEWER) {
          expect(pattern.test(code) ? `${file}: ${name}` : "ok", file).toBe("ok")
        }
      }
    })
  }
})
