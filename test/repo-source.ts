// A mutation run tests an instrumented copy of the package in `.stryker-tmp/<name>`. A test that judges source
// text reads the repository's own files through this helper, so it judges what is committed.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

/** The repository's root, also when the tests run from a copy under `.stryker-tmp`. */
export const REPO = resolve(import.meta.dirname, "..").replace(
  /[\\/]\.stryker-tmp[\\/][^\\/]+$/,
  "",
)

/** The text of a file of the repository, given relative to its root. */
export const readSource = (file: string): string => readFileSync(resolve(REPO, file), "utf8")
