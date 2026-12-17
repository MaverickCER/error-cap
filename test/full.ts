// The default diagnostics is "authored", which keeps no thrown text. Tests of what "full" keeps and redacts build
// their errors through these, which ask for "full" unless the test says otherwise.
import {
  createNormalizer as create,
  normalizeError as normalize,
  type NormalizeOptions,
} from "../src/index.js"

const full = (options: NormalizeOptions | undefined): NormalizeOptions | undefined => {
  if (options === undefined) return { diagnostics: "full" }
  // Options that are not an object are passed as they are, for the tests of unusable options.
  return typeof options === "object" && options !== null
    ? { diagnostics: "full", ...options }
    : options
}

export const createNormalizer: typeof create = (options) => create(full(options))
export const normalizeError: typeof normalize = (input, options) => normalize(input, full(options))
