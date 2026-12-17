import { existsSync, readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { tempDir } from "./temp-dir.js"

describe("temporary folders", () => {
  it("are made only through tempDir, which removes them", () => {
    const direct = readdirSync("test")
      .filter((file) => file.endsWith(".ts") && file !== "temp-dir.ts")
      .filter((file) => file !== "temp-dirs-guard.test.ts")
      .filter((file) => /\bmkdtemp(Sync)?\b/.test(readFileSync(`test/${file}`, "utf8")))
    expect(direct).toEqual([])
  })
  it("exist while the file runs", () => {
    expect(existsSync(tempDir("ec-guard-"))).toBe(true)
  })
})
