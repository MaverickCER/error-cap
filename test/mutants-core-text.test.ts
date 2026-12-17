// The text patterns, checked against the exact strings they accept and reject. Each test loads its module afresh,
// because a pattern is built when the module loads.
import { describe, expect, it, vi } from "vitest"

const load = async <T>(path: string): Promise<T> => {
  vi.resetModules()
  return (await import(path)) as T
}
const frames = () => load<typeof import("../src/frames/index.js")>("../src/frames/index.js")
const origin = () => load<typeof import("../src/origin/index.js")>("../src/origin/index.js")
const index = () => load<typeof import("../src/index.js")>("../src/index.js")
const bad = <T = never>(value: unknown): T => value as T

describe("V8 frame lines", () => {
  it.each([
    "at a.ts:12:34",
    "    at f (/app/a.ts:12:34)",
    "    at /app/a.ts:1:2",
    "    at Array.map (<anonymous>)",
    "    at async Promise.all (index 12)",
    "    at new Foo (native)",
  ])("keeps %j", async (line) => {
    const { keepFrames } = await frames()
    expect(keepFrames(`Error: m\n${line}`, "m")).toBe(line)
  })

  it.each(["xx at f (a.ts:1:2)", "    at a.ts:1:2 and more"])("drops %j", async (line) => {
    const { keepFrames } = await frames()
    expect(keepFrames(`Error: m\n${line}`, "m")).toBeUndefined()
  })
})

describe("Firefox and Safari frame lines", () => {
  it.each([
    "abc@/app/file.js:12:34",
    "fn@abc/d.js:1:2",
    "f@http://x/a.js:1:2",
    "@/app/file.js:12:34",
  ])("keeps %j", async (line) => {
    const { keepFrames } = await frames()
    expect(keepFrames(line, undefined)).toBe(line)
  })

  it.each(["f@/a.js:1:2 x", "fn@abc:1:2"])("drops %j", async (line) => {
    const { keepFrames } = await frames()
    expect(keepFrames(line, undefined)).toBeUndefined()
  })

  it.each(["[native code]", "forEach@[native code]"])("passes over %j", async (line) => {
    const { keepFrames } = await frames()
    expect(keepFrames(`fn@/a.js:1:2\n${line}`, undefined)).toBe("fn@/a.js:1:2")
  })

  it.each(["xx [native code]", "[native code] and more"])(
    "refuses a stack with %j",
    async (line) => {
      const { keepFrames } = await frames()
      expect(keepFrames(`fn@/a.js:1:2\n${line}`, undefined)).toBeUndefined()
    },
  )
})

describe("the header of a stack", () => {
  const frame = "    at f (a.js:1:2)"

  it.each([
    ["the message is inside other words", `Error at m\n${frame}`, "m"],
    ["text follows the message on its line", `Error: m extra\n${frame}`, "m"],
    ["a later line is not a frame and the message is empty", `Error\n${frame}\nnot a frame`, ""],
    ["a header alone", "Error", ""],
  ])("keeps nothing when %s", async (_label, stack, message) => {
    const { keepFrames } = await frames()
    expect(keepFrames(stack, message)).toBeUndefined()
  })

  it("accepts a header that is the message alone", async () => {
    const { keepFrames } = await frames()
    expect(keepFrames(`boom\n${frame}`, "boom")).toBe(frame)
  })

  it("accepts blank lines after an empty message", async () => {
    const { keepFrames } = await frames()
    expect(keepFrames(`Error\n${frame}\n`, "")).toBe(frame)
  })

  it("never keeps a message line that looks like a frame", async () => {
    const { keepFrames } = await frames()
    const message = "a@/x.js:1:2"
    expect(keepFrames(`${message}\nreal@/y.js:3:4`, message)).toBeUndefined()
  })

  it.each([
    ["an empty message", ""],
    ["no message", undefined],
  ])("reads a headerless stack with %s", async (_label, message) => {
    const { keepFrames } = await frames()
    const stack = "undefined@/a.js:1:2"
    expect(keepFrames(stack, message)).toBe(stack)
  })

  it("answers undefined, without throwing, for a message that is null", async () => {
    const { keepFrames } = await frames()
    expect(keepFrames(`Error: null\n${frame}`, null)).toBeUndefined()
  })

  it("cuts long lines before judging them", async () => {
    const { keepFrames } = await frames()
    const long = "x".repeat(3000)
    expect(keepFrames(`fn@/a/${long}.js:1:2`, undefined)).toBeUndefined()
    expect(keepFrames(`Error\n    at /a/${long}.js:1:2`, "")).toBeUndefined()
  })
})

describe("origin", () => {
  it("reads the whole line and column", async () => {
    const { parseOrigin } = await origin()
    expect(parseOrigin("    at f (/app/a.js:12:34)")).toEqual({
      file: "/app/a.js",
      line: 12,
      column: 34,
      function: "f",
    })
  })

  it.each(["fn@/a.js:1:2extra", "name@example.com:1:2", "fn@a.jsx.example:1:2"])(
    "finds none in %j",
    async (stack) => {
      const { parseOrigin } = await origin()
      expect(parseOrigin(stack)).toBeUndefined()
    },
  )

  it.each(["a.js", "a.cjs", "dir/file"])("accepts the file %s", async (file) => {
    const { parseOrigin } = await origin()
    expect(parseOrigin(`fn@${file}:1:2`)?.file).toBe(file)
  })

  it("judges a V8 line by its first 2000 characters only", async () => {
    const { parseOrigin } = await origin()
    const stack = `    at f (/${"a".repeat(3000)}.js:1:2)\ng@/b.js:3:4`
    expect(parseOrigin(stack)).toEqual({ file: "/b.js", line: 3, column: 4, function: "g" })
  })

  // The window then starts at the head of the run. What is past the scan limit is hidden either way; only a run
  // too long to start the window at hides the text after the last character as well.
  it.each([
    [65_536, ""],
    [65_537, "[REDACTED]"],
  ])(
    "with an unbroken run of %i before the window, shows %j after the last character",
    async (from, after) => {
      const { extractSnippet } = await origin()
      const offset = from + 10_100
      const snippet = extractSnippet("a".repeat(offset + 1), 1, offset + 1)
      expect(snippet?.after).toBe(after)
    },
  )
})

describe("a run too long to start the window at", () => {
  // With a large radius the text shown would reach into the run, where half of a secret may have been cut off.
  it("hides everything, however large the radius", async () => {
    const { extractSnippet } = await origin()
    const offset = 65_537 + 90_000
    const snippet = extractSnippet("a.".repeat(offset), 1, offset + 1, undefined, 80_000)
    expect(snippet).toEqual({ before: "[REDACTED]", at: "[REDACTED]", after: "[REDACTED]" })
  })
})

describe("fingerprints of unknown errors", () => {
  const print = async (diagnostics: Record<string, unknown>): Promise<string> => {
    const { fingerprintOf } = await origin()
    return fingerprintOf(bad({ identity: { code: "CORE.UNKNOWN", version: 1 }, diagnostics }))
  }

  it("uses the error name before the thrown type", async () => {
    expect(await print({ metadata: { errorName: "My Error" }, thrownType: "Other" })).toBe(
      "CORE.UNKNOWN@1|My Error",
    )
  })
  it("uses a class name from the thrown type", async () => {
    expect(await print({ thrownType: "TypeError" })).toBe("CORE.UNKNOWN@1|TypeError")
  })
  it.each(["object", "aB", "Error"])("leaves out the thrown type %s", async (thrownType) => {
    expect(await print({ thrownType })).toBe("CORE.UNKNOWN@1")
  })
  it("has only the code with nothing to add", async () => {
    expect(await print({})).toBe("CORE.UNKNOWN@1")
  })
})

describe("context timestamps", () => {
  it.each([
    "2026-01-02",
    "2026-01-02T03:04Z",
    "2026-01-02T03:04:05Z",
    "2026-01-02T03:04:05.5Z",
    "2026-01-02T03:04:05.123456789Z",
    "2026-01-02T03:04:05+05:30",
    "2026-01-02T03:04:05-0530",
  ])("accepts %s", async (timestamp) => {
    const m = await index()
    expect(m.normalizeError("x", { context: { timestamp } }).context).toEqual({ timestamp })
  })

  it.each(["(x) 2026-01-02", "2026-01-02 (x)", "2026-01-02T03:04:05+05"])(
    "rejects %j",
    async (timestamp) => {
      const m = await index()
      expect(() => m.createNormalizer().normalize("x", { context: { timestamp } })).toThrow(
        /^Invalid context/,
      )
    },
  )
})

describe("placeholders", () => {
  it("fills {name} and {$name} of any length", async () => {
    const { fillPlaceholders } =
      await load<typeof import("../src/fill/index.js")>("../src/fill/index.js")
    expect(fillPlaceholders("{abc} {$abc} {a} {1a}", { abc: "v", a: "w" })).toBe("v v w {1a}")
  })

  it("turns control characters of a value into spaces and removes them from client text", async () => {
    const { fillPlaceholders, removeControl } =
      await load<typeof import("../src/fill/index.js")>("../src/fill/index.js")
    expect(fillPlaceholders("{v}", { v: "ab\nc d" })).toBe("ab c d")
    expect(removeControl("a\u0000b‮c⁦d")).toBe("abcd")
  })
})

describe("language tags", () => {
  it.each([
    ["en", "en"],
    ["en-GB", "en-gb"],
    ["zh-Hant-TW", "zh-hant-tw"],
    ["1en", undefined],
    ["en!", undefined],
    ["e", undefined],
  ])("reads %s as %s", async (tag, expected) => {
    const { canonicalTag } = await load<typeof import("../src/messages/index.js")>(
      "../src/messages/index.js",
    )
    expect(canonicalTag(tag)).toBe(expected)
  })

  it("resolves an error whose public parameters are null", async () => {
    const m = await index()
    const resolver = m.createMessageResolver({ messages: {}, defaultLocale: "en" })
    const out = resolver.resolve(
      bad({ public: { message: "Plain.", messageId: "a.b", parameters: null } }),
    )
    expect(out).toEqual({ messageId: "a.b", message: "Plain.", locale: "und", via: "error" })
  })
})
