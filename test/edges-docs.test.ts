import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { defineError } from "../src/index.js"
import { syncDocs } from "../src/docs/index.js"
import { tempDir } from "./temp-dir.js"

const timeout = defineError({
  namespace: "RESULT",
  code: "TIMEOUT",
  category: "timeout",
  publicMessage: "It took too long.",
  alias: "result/timeout",
  troubleshooting: { text: "Try later.", action: "retry-later" },
})

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

describe("deeply nested types", () => {
  it("finds a code that is first met too deep and again near the top", () => {
    const dir = tempDir("ecdeep-")
    made.push(dir)
    mkdirSync(join(dir, "src"))
    mkdirSync(join(dir, "node_modules"))
    symlinkSync(
      join(process.cwd(), "node_modules", "typescript"),
      join(dir, "node_modules", "typescript"),
      "junction",
    )
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, types: [] },
        include: ["src"],
      }),
    )
    const depths = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    const wrap = (n: number): string => `${"Wrap<".repeat(n)}Box<Coded>${">".repeat(n)}`
    const source = [
      `interface Coded { readonly code: "result/timeout"; readonly retryable: boolean }`,
      `interface Box<T> { readonly value?: T }`,
      `interface Wrap<T> { readonly inner?: T }`,
      `interface Pair<A, B> { readonly a?: A; readonly b?: B }`,
      ...depths.map(
        (n) => `/** Case ${n}. */\nexport declare function f${n}(): Pair<${wrap(n)}, Box<Coded>>`,
      ),
    ].join("\n")
    writeFileSync(join(dir, "src", "a.ts"), source)
    syncDocs({ project: join(dir, "tsconfig.json"), definitions: [timeout], mode: "write" })
    const written = readFileSync(join(dir, "src", "a.ts"), "utf8")
    expect(written.match(/@error result\/timeout/g)).toHaveLength(depths.length)
  })
})
