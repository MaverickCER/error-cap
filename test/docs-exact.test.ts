import { beforeEach, describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import type * as Docs from "../src/docs/index.js"

const make = (code: string, extra: { messageId?: string; publicMessage?: string } = {}) =>
  defineError({
    namespace: "EX",
    code,
    category: "timeout",
    publicMessage: `${code} msg.`,
    alias: `e/${code.toLowerCase()}`,
    troubleshooting: null,
    ...extra,
  })
const a = make("A")
const b = make("B")
const c = make("C")
const find = (code: string) =>
  code === "e/a" ? a : code === "e/b" ? b : code === "e/c" ? c : undefined
const mark = (id: string): string => `[error-cap: id=ex.${id}; level=warning; next=none]`
const tag = (id: string): string => `@error e/${id} - ${id.toUpperCase()} msg. ${mark(id)}`
const block = (...lines: string[]): string =>
  ["/**", ...lines.map((l) => (l === "" ? " *" : ` * ${l}`)), " */"].join("\n")

// A fresh module for every test, so the module's patterns are built while the test runs.
let docs: typeof Docs
beforeEach(async () => {
  vi.resetModules()
  docs = await import("../src/docs/index.js")
})

const update = (comment: string, codes: string[], prune = false) =>
  docs.updateComment(comment, codes, find, prune)
const same = (text: string) => ({ text, added: [], annotated: [], stale: [] })

describe("marks", () => {
  const remark = (tail: string): string => update(`/**\n * @error e/a - ${tail}\n */`, ["e/a"]).text
  const marked = (words: string): string => `/**\n * @error e/a - ${words} ${mark("a")}\n */`

  it.each([
    ["no space", "w[error-cap: old]", "w"],
    ["two spaces", "w  [error-cap: old]", "w"],
    ["a word before", "w x[error-cap: old]", "w x"],
    ["spaces after", "w [error-cap: old]   ", "w"],
    ["a bracket in the id", "w [error-cap: id=a[0].b; level=info; next=fix-input]", "w"],
    ["a mid-line mark", "w [error-cap: old] y", "w [error-cap: old] y"],
    ["a trailing dot", "w [error-cap: old].", "w [error-cap: old]."],
    ["repeated marks", "w [error-cap: one] [error-cap: two]", "w"],
  ])("handles %s", (_name, tail, words) => {
    expect(remark(tail)).toBe(marked(words))
  })

  it("reports nothing for a tag that already has its mark", () => {
    const comment = block(tag("a"))
    expect(update(comment, ["e/a"])).toEqual(same(comment))
  })

  it("puts definition text on one line with single spaces and an escaped closer", () => {
    const odd = make("ODD", { messageId: "m  */ n", publicMessage: "one \n\t two */" })
    expect(docs.updateComment("/**\n */", ["e/odd"], () => odd, false).text).toBe(
      "/**\n * @error e/odd - one two *\\/ [error-cap: id=m *\\/ n; level=warning; next=none]\n */",
    )
  })
})

describe("tag lines", () => {
  it.each([
    ["no indent", "*@error e/c - x"],
    ["a wide indent", "   *   @error   e/c - x"],
  ])("reads a tag with %s", (_name, line) => {
    expect(update(`/**\n${line}\n */`, []).stale).toEqual(["e/c"])
  })

  it("reads a code that ends the line", () => {
    expect(update(block("@error e/c"), []).stale).toEqual(["e/c"])
  })

  it.each([
    ["prose naming the tag", "Write * @error e/c here."],
    ["a longer tag name", "@errors e/c"],
  ])("ignores %s", (_name, line) => {
    expect(update(block(line), []).stale).toEqual([])
  })

  it("keeps one tag when its words hold a line separator", () => {
    const result = update(block("@error e/a - one two"), ["e/a"])
    expect(result.added).toEqual([])
    expect(result.annotated).toEqual(["e/a"])
  })
})

describe("doc comment shape", () => {
  it.each([
    ["text before", "x /** y */"],
    ["text after", "/** y */ x"],
    ["a plain comment", "/* y */"],
    ["an empty comment", "/**/"],
  ])("leaves %s alone", (_name, comment) => {
    expect(update(comment, ["e/a"])).toEqual(same(comment))
  })

  it("splits a one-line comment", () => {
    expect(update("/** Does. */", ["e/a"]).text).toBe(block("Does.", tag("a")))
  })

  it("takes the indent from the second line only when it starts with a star", () => {
    expect(update("/**\nDoes   * x\n*/", ["e/a"]).text).toBe(`/**\nDoes   * x\n * ${tag("a")}\n*/`)
  })

  it.each([
    ["no space", "/**@error e/a - w"],
    ["several spaces", "/**   @error e/a - w"],
  ])("moves an opening-line tag with %s", (_name, first) => {
    expect(update(`${first}\n */`, ["e/a"]).text).toBe(`/**\n * @error e/a - w ${mark("a")}\n */`)
  })

  it("leaves a nested opener on the first line alone", () => {
    expect(update("/** see /**@error e/c\n */", []).stale).toEqual([])
  })

  it("keeps a closing line made of stars", () => {
    expect(update("/**\n * Does.\n **/", ["e/a"]).text).toBe(`/**\n * Does.\n * ${tag("a")}\n **/`)
  })

  it("keeps a comment as written when nothing changes, even with prune", () => {
    expect(update("/** Does. */", [], true)).toEqual(same("/** Does. */"))
  })
})

describe("where a tag ends", () => {
  it.each([
    ["a star and at-sign in prose", "  b * @c"],
    ["a closer in prose", "  b */ c"],
  ])("continues past %s unless it closes the line", (_name, line) => {
    const out = update(block("@error e/a - w", line, "  d"), ["e/a"]).text
    expect(out).toBe(block("@error e/a - w", line, `  d ${mark("a")}`))
  })

  it.each([
    ["no indent", "*"],
    ["a wide indent", "   *  "],
  ])("stops at a tag and a blank line with %s", (_name, star) => {
    for (const next of [`${star}@remarks r`, star]) {
      const comment = `/**\n * @error e/a - w\n${next}\n */`
      expect(update(comment, ["e/a"]).text).toBe(
        `/**\n * @error e/a - w ${mark("a")}\n${next}\n */`,
      )
    }
  })
})

describe("existing tags", () => {
  it("prunes several stale tags from the bottom", () => {
    const comment = block("@error e/b - one", "  more", "@error e/c - two", "@remarks r")
    expect(update(comment, [], true)).toEqual({
      text: block("@remarks r"),
      added: [],
      annotated: [],
      stale: ["e/c", "e/b"],
    })
  })

  it("keeps stale tags while adding without prune, after the last tag", () => {
    const comment = block("@error e/b - old", "@remarks r")
    expect(update(comment, ["e/a"])).toEqual({
      text: block("@error e/b - old", tag("a"), "@remarks r"),
      added: ["e/a"],
      annotated: [],
      stale: ["e/b"],
    })
  })
})

describe("where new tags go", () => {
  it.each([false, true])("goes after the last kept tag (prune %s)", (prune) => {
    const comment = block(`@error e/b - w ${mark("b")}`, "@remarks r")
    expect(update(comment, ["e/b", "e/a"], prune).text).toBe(
      block(`@error e/b - w ${mark("b")}`, tag("a"), "@remarks r"),
    )
  })

  it("goes at the end when pruning removed the last tag", () => {
    expect(update(block("@error e/b - old", "@remarks r"), ["e/a"], true).text).toBe(
      block("@remarks r", tag("a")),
    )
  })

  it("counts earlier pruned lines", () => {
    const comment = block("@error e/b - old", `@error e/c - w ${mark("c")}`, "@remarks r")
    expect(update(comment, ["e/c", "e/a"], true).text).toBe(
      block(`@error e/c - w ${mark("c")}`, tag("a"), "@remarks r"),
    )
  })

  it("follows the last of three tags", () => {
    const tags = ["a", "b", "c"].map((id) => `@error e/${id} - w ${mark(id)}`)
    const d = make("D")
    const out = docs.updateComment(
      block(...tags, "@remarks r"),
      ["e/a", "e/b", "e/c", "e/d"],
      (code) => find(code) ?? d,
      false,
    ).text
    expect(out).toBe(block(...tags, `@error e/d - D msg. ${mark("d")}`, "@remarks r"))
  })

  it.each([false, true])("goes at the end without tags or params (prune %s)", (prune) => {
    expect(update(block("Does.", "", "More."), ["e/a"], prune).text).toBe(
      block("Does.", "", "More.", tag("a")),
    )
  })

  it.each(["@param x", "@return x", "@returns x"])("goes after %s", (entry) => {
    expect(update(block(entry, "", "More."), ["e/a"]).text).toBe(
      block(entry, tag("a"), "", "More."),
    )
  })

  it.each([
    ["no indent", "*@param x", "*"],
    ["a wide indent", "   *   @param x", "   *"],
  ])("reads an entry and a blank line with %s", (_name, entry, blank) => {
    expect(update(`/**\n${entry}\n${blank}\n * More.\n */`, ["e/a"]).text).toBe(
      `/**\n${entry}\n${entry.slice(0, entry.indexOf("*"))}* ${tag("a")}\n${blank}\n * More.\n */`,
    )
  })

  it("does not take prose naming @param for an entry", () => {
    const lines = ["Use a * @param x.", "", "More."]
    expect(update(block(...lines), ["e/a"]).text).toBe(block(...lines, tag("a")))
  })

  it("does not stop an entry at prose holding a star and at-sign", () => {
    expect(update(block("@param x", "  a * @y", "", "More."), ["e/a"]).text).toBe(
      block("@param x", "  a * @y", tag("a"), "", "More."),
    )
  })
})
