import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { tempDir } from "./temp-dir.js"

describe("the README quick start", () => {
  it("runs as written against the built package and prints what it says", () => {
    const readme = readFileSync("README.md", "utf8")
    const section = readme.slice(readme.indexOf("## Install and verify"))
    const code = /```ts\n([\s\S]*?)```/.exec(section)?.[1] ?? ""
    const dir = tempDir("ec-quick-")
    mkdirSync(join(dir, "node_modules", "@maverickcer"), { recursive: true })
    symlinkSync(process.cwd(), join(dir, "node_modules", "@maverickcer", "error-cap"), "dir")
    writeFileSync(join(dir, "start.mjs"), code)
    const out = execFileSync(process.execPath, ["start.mjs"], { cwd: dir, encoding: "utf8" })
    expect(out.trim()).toBe("We could not find that order.")
    expect(section).toContain("It prints `We could not find that order.`")
  })
})
