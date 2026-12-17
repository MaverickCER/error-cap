import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { REPO } from "./repo-source.js"

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : [join(dir, entry.name)],
  )

// Each unit of the package lives in its own folder under src; only the root barrel stands beside them.
describe("the layout of src", () => {
  it("holds folders and index.ts only", () => {
    const files = readdirSync("src", { withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => entry.name)
    expect(files).toEqual(["index.ts"])
  })
  it("gives every folder an index", () => {
    const missing = readdirSync("src", { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) => !readdirSync(`src/${entry.name}`).includes("index.ts"))
      .map((entry) => entry.name)
    expect(missing).toEqual([])
  })
})

describe("every source file is one git keeps", () => {
  it("has no file that an ignore pattern hides", () => {
    const hidden = spawnSync("git", ["check-ignore", ...sources("src")], {
      cwd: REPO,
      encoding: "utf8",
    })
    expect(hidden.stdout).toBe("")
  })
})
