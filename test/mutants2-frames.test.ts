import { beforeEach, describe, expect, it, vi } from "vitest"

// The patterns are built when the module loads, so each test loads the module itself.
async function load() {
  return (await import("../src/frames/frames.js")).keepFrames
}

beforeEach(() => {
  vi.resetModules()
})

const under = (line: string): string => `Error: boom\n${line}`

describe("V8 frame lines", () => {
  it.each([
    "at a.js:1:2",
    "    at a.js:1:2",
    "    at /src/app.js:12:34",
    "    at run (/src/app.js:12:34)",
    "    at Object.run (<anonymous>)",
    "    at Array.map (native)",
    "    at Promise.all (index 1)",
    "    at Promise.all (index 12)",
  ])("keeps %j", async (line) => {
    const keepFrames = await load()
    expect(keepFrames(under(line), "boom")).toBe(line)
  })

  it.each(["that a.js:1:2", "xat a.js:1:2", "    at a.js:1:2 and more", "some text"])(
    "drops %j",
    async (line) => {
      const keepFrames = await load()
      expect(keepFrames(under(line), "boom")).toBeUndefined()
    },
  )

  it("drops a line whose position lies past the 2000th character", async () => {
    const keepFrames = await load()
    expect(keepFrames(under(`    at ${"x".repeat(2000)}:1:2`), "boom")).toBeUndefined()
  })
})

describe("Firefox and Safari lines", () => {
  it.each(["a.js@x.js:1:2", "run@http://host/dir/app.js:12:34", "@/abc:1:2"])(
    "keeps %j",
    async (line) => {
      const keepFrames = await load()
      expect(keepFrames(line, undefined)).toBe(line)
    },
  )

  it.each(["hello", "run@x.js:1:2 and more", "run@name:1:2", `run@/${"x".repeat(2000)}.js:1:2`])(
    "keeps nothing when a line is %j",
    async (line) => {
      const keepFrames = await load()
      expect(keepFrames(`a@x.js:1:2\n${line}`, undefined)).toBeUndefined()
    },
  )

  it.each(["[native code]", "forEach@[native code]"])("passes over %j", async (line) => {
    const keepFrames = await load()
    expect(keepFrames(`a@x.js:1:2\n${line}`, undefined)).toBe("a@x.js:1:2")
  })

  it.each(["[native code] and more", "more [native code]"])(
    "does not take %j for a native frame",
    async (line) => {
      const keepFrames = await load()
      expect(keepFrames(`a@x.js:1:2\n${line}`, undefined)).toBeUndefined()
    },
  )
})

describe("the header of a stack", () => {
  const frame = "    at a.js:1:2"

  it("is accepted when the message opens the stack", async () => {
    const keepFrames = await load()
    expect(keepFrames(`boom\n${frame}`, "boom")).toBe(frame)
  })

  it("is refused when the message does not follow a name", async () => {
    const keepFrames = await load()
    expect(keepFrames(`xxboom\n${frame}`, "boom")).toBeUndefined()
  })

  it("is refused when text follows the message on its line", async () => {
    const keepFrames = await load()
    expect(keepFrames(`Error: boom tail\n${frame}`, "boom")).toBeUndefined()
  })

  it("gives nothing, without throwing, when there is no message", async () => {
    const keepFrames = await load()
    expect(keepFrames("Error: boom", undefined)).toBeUndefined()
  })

  it("keeps a message shaped like a frame out of the frames", async () => {
    const keepFrames = await load()
    expect(keepFrames("a@x.js:1:2\nb@y.js:3:4", "a@x.js:1:2")).toBeUndefined()
  })

  it("reads an empty message as no header", async () => {
    const keepFrames = await load()
    expect(keepFrames("a@x.js:1:2", "")).toBe("a@x.js:1:2")
  })

  it("reads a missing message as no header", async () => {
    const keepFrames = await load()
    expect(keepFrames("undefined@x.js:1:2", undefined)).toBe("undefined@x.js:1:2")
  })

  it("accepts a one-line header over frames and a final line end", async () => {
    const keepFrames = await load()
    expect(keepFrames(`Error\n${frame}\n`, "")).toBe(frame)
  })

  it("refuses a one-line header over any other line", async () => {
    const keepFrames = await load()
    expect(keepFrames(`Error\n${frame}\nfoo`, "")).toBeUndefined()
  })
})
