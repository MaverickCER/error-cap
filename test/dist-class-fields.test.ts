import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "dist")
const HELPERS =
  /__publicField|__defNormalProp|__privateAdd|__privateGet|__privateSet|__publicMethod|__name\(/

describe("the built bundles keep class fields as written", () => {
  it("needs the build output", () => {
    expect(existsSync(join(DIST, "index.js"))).toBe(true)
  })
  it("holds no class-field helper in any ES module of the node entries", () => {
    const files = readdirSync(DIST).filter(
      (f) => f.endsWith(".js") && !["result.js", "tooling.js"].includes(f),
    )
    expect(files.length).toBeGreaterThan(5)
    const bad = files.filter((f) => HELPERS.test(readFileSync(join(DIST, f), "utf8")))
    expect(bad).toEqual([])
  })
  it("holds no class-field helper in the CommonJS node entries", () => {
    const files = readdirSync(DIST).filter(
      (f) => f.endsWith(".cjs") && !["result.cjs", "tooling.cjs"].includes(f),
    )
    const bad = files.filter((f) => HELPERS.test(readFileSync(join(DIST, f), "utf8")))
    expect(bad).toEqual([])
  })
  it("holds no class-field helper in the small ES2020 entries either", () => {
    const bad = ["result.js", "result.cjs", "tooling.js", "tooling.cjs"].filter((f) =>
      HELPERS.test(readFileSync(join(DIST, f), "utf8")),
    )
    expect(bad).toEqual([])
  })
})
