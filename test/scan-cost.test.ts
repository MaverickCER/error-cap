import { describe, expect, it } from "vitest"
import { DEFAULT_REDACTION, redactString } from "../src/redaction/index.js"
import { growth } from "./timing-support.js"
import { resolve } from "node:path"
import { REPO } from "./repo-source.js"

/** The fastest of a few runs, which keeps a busy machine from deciding the result. */
type Redaction = Pick<
  typeof import("../src/redaction/redaction.js"),
  "redactString" | "DEFAULT_REDACTION"
>

function best(text: string, from: Redaction = { redactString, DEFAULT_REDACTION }): number {
  let fastest = Infinity
  for (let i = 0; i < 11; i++) {
    const start = performance.now()
    from.redactString(text, from.DEFAULT_REDACTION, () => undefined)
    fastest = Math.min(fastest, performance.now() - start)
  }
  return fastest
}

const unit = (piece: string, size: number): string => piece.repeat(Math.ceil(size / piece.length))

describe("the cost of reading hostile text grows with its length", () => {
  it.each(["12 ", "a1b2c3d4 ", "1234 5678 ", "4111 1111 1111 1111 ", "1-2-3-4-5-6-7-8-9-0-"])(
    "stays linear for repeats of %j",
    (piece) => {
      const small = unit(piece, 8_000)
      const large = unit(piece, 64_000)
      const run = (text: string) => () =>
        void redactString(text, DEFAULT_REDACTION, () => undefined)
      // Quadratic work would cost about eight times; four and a half leaves room for noise.
      expect(growth(run(small), run(large), 8)).toBeLessThan(4.5)
    },
  )

  it("costs digit-heavy text only a small multiple of plain text", async () => {
    // Times the committed source: a mutation run's counters weigh on the digit loops far more than on plain text.
    const source = (await import(resolve(REPO, "src/redaction/redaction.ts"))) as Redaction
    const time = (text: string): number => best(text, source)
    const plain = time(unit("abcdefgh ", 64_000))
    const digits = time(unit("12 ", 64_000))
    expect(digits / Math.max(plain, 0.5)).toBeLessThan(12)
  })
})
