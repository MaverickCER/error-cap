import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// scripts/typedoc-minimatch.mjs gives TypeDoc a method that minimatch 11 keeps private. A new major of either
// means the shim is looked at again.
const here = createRequire(import.meta.url)
const fromTypedoc = createRequire(here.resolve("typedoc"))
const versionOf = (entry: string): string => {
  let dir = dirname(entry)
  for (;;) {
    try {
      const found = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        version?: string
      }
      if (found.version !== undefined) return found.version
    } catch {
      // A folder without a manifest.
    }
    dir = dirname(dir)
  }
}

describe("the TypeDoc and minimatch versions the shim is written for", () => {
  it("uses typedoc 0.28, and minimatch 11 under it", () => {
    expect(versionOf(here.resolve("typedoc"))).toMatch(/^0\.28\./)
    expect(versionOf(fromTypedoc.resolve("minimatch"))).toMatch(/^11\./)
  })
  it("loads the shim in both TypeDoc builds", () => {
    expect(readFileSync("typedoc.json", "utf8")).toContain("./scripts/typedoc-minimatch.mjs")
    const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>
    }
    expect(manifest.scripts["docs:api:report"]).toContain(
      "--plugin ./scripts/typedoc-minimatch.mjs",
    )
  })
})
