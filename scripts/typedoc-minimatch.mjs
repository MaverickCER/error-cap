// minimatch 11 made matchOne private; TypeDoc 0.28 still calls it to decide whether to enter a directory.
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
const fromTypedoc = createRequire(createRequire(import.meta.url).resolve("typedoc"))
const esm = fromTypedoc.resolve("minimatch").replace(/([\\/])commonjs([\\/])/, "$1esm$2")
const { Minimatch } = await import(pathToFileURL(esm).href)
if (typeof Minimatch.prototype.matchOne !== "function") {
  Minimatch.prototype.matchOne = function (file, _row, partial) {
    return this.match(file.join("/"), partial)
  }
}
export function load() {}
