import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll } from "vitest"

// Every temporary folder a test file makes comes from here, so each is removed when the file ends, whether its tests
// passed or failed, and again when the process exits early.
const made: string[] = []
const removeAll = (): void => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}
afterAll(removeAll)
process.once("exit", removeAll)

/** A new empty folder under the system temporary folder, removed after the test file. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  made.push(dir)
  return dir
}
