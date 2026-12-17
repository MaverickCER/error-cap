// Exact redaction spans for values, patterns, the scan limit and split keys. `vitest.config.ts` runs this file
// early, so a change in the search for values fails here on short texts.
import { describe, expect, it } from "vitest"
import { createRedactionPolicy, findSecrets, MAX_SCAN_LENGTH } from "../src/redaction/redaction.js"

const ignore = (): void => undefined

describe("redaction spans", () => {
  const find = (values: readonly string[], text: string): unknown =>
    createRedactionPolicy({ values }).findValues(text)

  it("finds each occurrence once and joins those that overlap", () => {
    expect(find(["abc"], "xxabcxxxxxx")).toEqual([[2, 5]])
    expect(find(["abc"], "xxabcxxxxx")).toEqual([[2, 5]])
    expect(find(["abc"], "abcxxxxxxx")).toEqual([[0, 3]])
    expect(find(["abc"], "abcxxxxxx")).toEqual([[0, 3]])
    expect(find(["abc"], "abc-abc")).toEqual([
      [0, 3],
      [4, 7],
    ])
    expect(find(["aa"], "aaaa")).toEqual([[0, 4]])
    expect(find(["a"], "aaa")).toEqual([[0, 3]])
    expect(find(["abc"], "nothing here")).toEqual([])
  })
  it.each([
    ["abcd", "YWJjZA=="],
    ["abcde", "YWJjZGU="],
    ["abcdef", "YWJjZGVm"],
    ["a>>b?~", "YT4+Yj9+"],
  ])("finds %s written in base64", (value, encoded) => {
    expect(find([value], `[${encoded}]`)).toContainEqual([1, 1 + encoded.length])
  })
  it("reads a text made of surrogate pairs to its end", () => {
    expect(find(["\u{1F600}"], "\u{1F600}\u{1F600}")).toEqual([[0, 4]])
  })
  it("places a pattern match inside a JSON string at its place in the text", () => {
    const policy = createRedactionPolicy({ patterns: [/den$/g] })
    const text = '{"note":"hidden"}'
    expect(findSecrets(text, policy, ignore)).toEqual([[12, 15]])
  })
  it("reads only up to the scan limit and replaces the rest", () => {
    const policy = createRedactionPolicy({ patterns: [/q$/g] })
    const head = `${"-".repeat(MAX_SCAN_LENGTH - 1)}q`
    expect(findSecrets(`${head}---`, policy, ignore)).toEqual([
      [MAX_SCAN_LENGTH - 1, MAX_SCAN_LENGTH],
      [MAX_SCAN_LENGTH, MAX_SCAN_LENGTH + 3],
    ])
    expect(findSecrets(head, policy, ignore)).toEqual([[MAX_SCAN_LENGTH - 1, MAX_SCAN_LENGTH]])
  })
  it.each([
    ["glued to a letter", "xsk_live_abcdefgh 12345678", 1],
    ["in capitals", "SK_LIVE_abcdefgh 12345678", 0],
  ])("hides both parts of a split key %s", (_name, text, from) => {
    expect(findSecrets(text, createRedactionPolicy(), ignore)).toEqual([[from, text.length]])
  })
})
