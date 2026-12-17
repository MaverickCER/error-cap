import { beforeEach, describe, expect, it, vi } from "vitest"

// Values built when a module first loads: each test loads the module again so it judges what is built now.
beforeEach(() => {
  vi.resetModules()
})

const SECOND = "1" + "bcdefghj"

describe("a Stripe key cut by a space", () => {
  it.each([
    ["glued to a word before it", "x" + "sk_" + "live_" + "abcdefgh"],
    ["written in capitals", "SK_" + "LIVE_" + "ABCDEFGH"],
  ])("hides the second part when %s", async (_case, first) => {
    const { DEFAULT_REDACTION, redactString } = await import("../src/redaction/redaction.js")
    const out = redactString(`key ${first} ${SECOND} end`, DEFAULT_REDACTION, () => undefined)
    expect(out).not.toContain(SECOND)
    expect(out).toContain(" end")
  })
})

describe("text for a line of Markdown", () => {
  it("turns line breaks into spaces and escapes markup", async () => {
    const { markdownText } = await import("../src/report/report.js")
    expect(markdownText("a|b\r\nc_d e")).toBe("a\\|b c\\_d e")
  })
})
