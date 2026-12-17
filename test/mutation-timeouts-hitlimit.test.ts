// Volume sentinels. A mutation run stops a changed program that runs one spot more than ten times as
// often as the unchanged program did, and records it as a timeout instead of a kill. These tests run the
// three recursive spots (the mark remover in the docs rewriter and the depth cut in the safe copier) many
// times with small inputs, so the unchanged program's count is high enough that a changed program fails
// an assertion or overflows the stack before it reaches the limit.
import { describe, expect, it } from "vitest"
import { defineError, resolveLimits } from "../src/index.js"
import { DEFAULT_REDACTION } from "../src/redaction/index.js"
import { updateComment } from "../src/docs/index.js"
import { Collector, newPass, toJsonRecord } from "../src/safe/index.js"

const def = defineError({
  namespace: "SENT",
  code: "ONE",
  category: "timeout",
  publicMessage: "Slow.",
  alias: "s/one",
  troubleshooting: null,
})
const mark = "[error-cap: id=sent.one; level=warning; next=none]"
const find = (code: string) => (code === "s/one" ? def : undefined)

describe("mark remover volume", () => {
  it("leaves 2000 tags with one repeated mark unchanged, quickly", () => {
    const tag = `   * @error s/one - Slow. ${mark} ${mark}`
    const lines = Array.from({ length: 2000 }, () => tag)
    const comment = ["/**", "   * Saves it.", "   *", ...lines, "   */"].join("\n")
    const started = Date.now()
    const out = updateComment(comment, ["s/one"], find, false)
    // A tag with two marks is rewritten to one mark, so every tag counts as annotated once.
    expect(out.annotated).toHaveLength(2000)
    expect(out.text.split("\n")).toHaveLength(comment.split("\n").length)
    expect(out.text).not.toContain(`${mark} ${mark}`)
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it("is stable when run again on its own output", () => {
    const tag = `   * @error s/one - Slow. ${mark}`
    const lines = Array.from({ length: 2000 }, () => tag)
    const comment = ["/**", "   * Saves it.", "   *", ...lines, "   */"].join("\n")
    const out = updateComment(comment, ["s/one"], find, false)
    expect(out.text).toBe(comment)
    expect(out.annotated).toEqual([])
  })
})

describe("depth cut volume", () => {
  it("cuts 1500 small structures at the limit and records each cut once per pass", () => {
    const limits = resolveLimits({ maxTraversalDepth: 2 })
    for (let i = 0; i < 1500; i++) {
      const c = new Collector()
      const out = toJsonRecord(
        { a: { b: { c: { d: 1 } } } },
        newPass(limits, DEFAULT_REDACTION),
        c,
        "v",
        "r",
      )
      expect(out).toEqual({ a: { b: "[MaxDepth]" } })
      expect(c.records).toStrictEqual([{ kind: "traversal-depth", where: "v" }])
    }
  })
})
