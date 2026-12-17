import { describe, expect, it } from "vitest"
import { ignore, load } from "./redaction-exact-load.js"

const R = "[REDACTED]"

/**
 * Runs `work` with a cap on the string and pattern calls it may make, so a loop that stops advancing fails at
 * once instead of running until a time limit.
 */
function bounded<T>(work: () => T, limit = 200_000): T {
  const restore: (() => void)[] = []
  let calls = 0
  const cap = (owner: object, name: string): void => {
    const original = Reflect.get(owner, name) as (...args: unknown[]) => unknown
    Reflect.set(owner, name, function (this: unknown, ...args: unknown[]) {
      if (++calls > limit) throw new Error("the loop is not advancing")
      return Reflect.apply(original, this, args)
    })
    restore.push(() => Reflect.set(owner, name, original))
  }
  for (const name of ["charCodeAt", "charAt", "indexOf", "slice"]) cap(String.prototype, name)
  cap(RegExp.prototype, "exec")
  try {
    return work()
  } finally {
    for (const undo of restore) undo()
  }
}

async function spans(values: readonly string[], text: string) {
  const m = await load()
  return bounded(() => m.createRedactionPolicy({ values }).findValues(text))
}

/** The redacted form of `text`, with the same cap on the walk. */
async function redact(text: string, values?: readonly string[]): Promise<string> {
  const m = await load()
  return bounded(() => {
    const policy = m.createRedactionPolicy(values === undefined ? {} : { values })
    return m.redactString(text, policy, ignore)
  })
}

const b64 = (value: string): string => Buffer.from(value, "utf8").toString("base64")
const bare = (value: string): string => b64(value).replace(/=+$/, "")

describe("where a value stands", () => {
  it("gives one span for each separate place", async () => {
    expect(await spans(["qzkv"], "xx qzkv yy qzkv")).toEqual([
      [3, 7],
      [11, 15],
    ])
    expect(await spans(["qzkv"], " qzkv  qzkv ")).toEqual([
      [1, 5],
      [7, 11],
    ])
    expect(await spans(["qzkv"], "nothing")).toEqual([])
  })

  it("joins places that overlap or touch into one", async () => {
    expect(await spans(["qqqq"], "qqqqqq!")).toEqual([[0, 6]])
    expect(await spans(["qzkv"], "qzkvqzkv!")).toEqual([[0, 8]])
  })

  it("reads nothing as a value when none is given", async () => {
    expect(await redact("Stryker was here")).toBe("Stryker was here")
  })
})

describe("the forms of a value", () => {
  it.each(["qzkv", "qzkv7", "qzkv78", "qzkv789", "q~ü€z!", "???>>>~~~"])(
    "hides %s in base64, padded, bare and URL-safe",
    async (value) => {
      const m = await load()
      const policy = bounded(() => m.createRedactionPolicy({ values: [value] }))
      const urlSafe = bare(value).replaceAll("+", "-").replaceAll("/", "_")
      for (const form of [b64(value), bare(value), urlSafe])
        expect([form, bounded(() => policy.findValues(`<${form}>`))]).toEqual([
          form,
          expect.arrayContaining([[1, form.length + 1]]),
        ])
    },
  )

  it("replaces the padding along with the value", async () => {
    expect(await redact(`a ${b64("qzkv")} z`, ["qzkv"])).toBe(`a ${R} z`)
  })

  it("has no base64 form for a value of 3 characters", async () => {
    expect(await redact(`a ${b64("qzk")} z`, ["qzk"])).toBe(`a ${b64("qzk")} z`)
  })

  it("hides percent escapes written in lower case", async () => {
    expect(await redact("a qz%2fkv%3awj z", ["qz/kv:wj"])).toBe(`a ${R} z`)
  })

  it("hides the URL form of a value with a lone surrogate", async () => {
    const value = `qz${String.fromCharCode(0xd800)}kv`
    expect(await redact("a qz%EF%BF%BDkv z", [value])).toBe(`a ${R} z`)
  })
})
