import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { syncDocs } from "../src/docs/index.js"
import { tempDir } from "./temp-dir.js"

describe("the docs scan without the TypeScript compiler", () => {
  it("says what to install instead of failing to find a module", () => {
    const dir = tempDir("no-ts-")
    try {
      writeFileSync(join(dir, "tsconfig.json"), "{}")
      expect(() =>
        syncDocs({ project: join(dir, "tsconfig.json"), definitions: [], mode: "check" }),
      ).toThrow("install it with: npm install --save-dev typescript")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
